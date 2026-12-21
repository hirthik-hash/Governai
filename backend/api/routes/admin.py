# backend/api/routes/admin.py

"""
Managing people and resources from the web app (Phase 9). Administrators only.

  GET   /admin/users                  everyone, with their API role and whether they can sign in
  POST  /admin/users                  add a person (a generated password is returned once)
  PATCH /admin/users/{id}             edit name, department, job title, clearance, approver, blocked
  PUT   /admin/users/{id}/role        make a person an administrator, or an ordinary user
  POST  /admin/users/{id}/password    reset a password (generated and returned once, or chosen)
  GET   /admin/resources    POST /admin/resources    PATCH /admin/resources/{id}
  GET   /admin/activity               what administrators changed, newest first

Nothing is ever deleted: past decisions refer to people and resources. Every change is logged in the SAME
transaction as the change itself (a password reset is logged right after it, and never with the password).
Changes apply to the next request, because people and resources are read from the database each time.
These are plain `def` routes because they use database sessions. Never open a second session while one is
writing: the in-memory test database shares one connection.
"""

from dataclasses import replace
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from api.admin_schemas import (
    ActivityResponse, AdminActionOut, NewResourceRequest, NewUserRequest, NewUserResponse, PasswordResetRequest,
    PasswordResetResponse, ResourceEditRequest, ResourceListResponse, ResourceOut, RoleChangeRequest,
    UserEditRequest, UserListResponse, UserOut,
)
from api.dependencies import get_auth_service, get_session_factory, require_admin
from auth.passwords import MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH
from auth.roles import ROLE_ADMIN, ROLE_USER
from auth.service import AuthService, Principal
from data.seed_data import Resource, Sensitivity, User
from database.admin_actions import add_action, list_actions
from database.credentials import DatabaseCredentialStore
from database.models import UserModel
from database.repositories import (
    DuplicateRecordError, InvalidReportingChainError, RecordNotFoundError, ResourceRepository, UserRepository,
)
from database.session import session_scope
from provisioning import SpecError, generate_password, parse_spec

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])


def _user_out(user: User, api_role: str, can_sign_in: bool) -> UserOut:
    return UserOut(
        id=user.id, name=user.name, department=user.department, role=user.role,
        clearance_level=user.clearance_level, is_blacklisted=user.is_blacklisted,
        reports_to=user.reports_to or "", api_role=api_role, can_sign_in=can_sign_in,
    )


def _can_sign_in(session_factory: sessionmaker, user_id: str) -> bool:
    return DatabaseCredentialStore(session_factory).get_password_hash(user_id) is not None


def _resource_out(resource: Resource) -> ResourceOut:
    return ResourceOut(
        id=resource.id, name=resource.name, department=resource.department, sensitivity=resource.sensitivity.value,
        resource_type=resource.resource_type, required_clearance=resource.required_clearance,
    )


def _plain(value):
    return value.value if isinstance(value, Sensitivity) else value


def _check_password_length(password: str) -> None:
    if not MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH:
        raise HTTPException(
            status_code=422,
            detail=f"The password must be {MIN_PASSWORD_LENGTH} to {MAX_PASSWORD_LENGTH} characters long.",
        )


# ------------------------------------------------------------------ people

@router.get("/users", response_model=UserListResponse)
def list_users(session_factory: sessionmaker = Depends(get_session_factory)):
    session = session_factory()
    try:
        people = [(row.to_domain(), row.api_role) for row in session.scalars(select(UserModel).order_by(UserModel.id))]
    finally:
        session.close()
    users = [_user_out(user, role, _can_sign_in(session_factory, user.id)) for user, role in people]
    return UserListResponse(count=len(users), users=users)


@router.post("/users", response_model=NewUserResponse, status_code=201)
def create_user(
    body: NewUserRequest,
    principal: Principal = Depends(require_admin),
    session_factory: sessionmaker = Depends(get_session_factory),
    auth_service: AuthService = Depends(get_auth_service),
):
    person = {
        "id": body.id, "name": body.name, "department": body.department, "role": body.role,
        "clearance_level": body.clearance_level, "is_blacklisted": body.is_blacklisted, "admin": body.admin,
    }
    if body.reports_to:
        person["reports_to"] = body.reports_to
    try:
        spec = parse_spec({"users": [person]})    # the same rules manage.py applies
    except SpecError as error:
        raise HTTPException(status_code=422, detail="; ".join(error.problems))
    user = spec.users[0]

    generated = None
    password = body.password
    if password is None:
        password = generated = generate_password()
    else:
        _check_password_length(password)

    role = ROLE_ADMIN if user.id in spec.admin_ids else ROLE_USER
    try:
        with session_scope(session_factory) as session:
            repo = UserRepository(session)
            if user.reports_to and not repo.exists(user.reports_to):
                raise HTTPException(status_code=422, detail=f"The approver '{user.reports_to}' does not exist.")
            repo.add(user)
            session.get(UserModel, user.id).api_role = role
            add_action(session, principal.user.id, "user_created", "user", user.id, {
                "name": user.name, "department": user.department, "role": user.role,
                "clearance_level": user.clearance_level, "reports_to": user.reports_to,
                "is_blacklisted": user.is_blacklisted, "api_role": role,
            })
    except DuplicateRecordError:
        raise HTTPException(status_code=409, detail=f"A user with id '{user.id}' already exists.")
    except InvalidReportingChainError as error:
        raise HTTPException(status_code=422, detail=str(error))

    auth_service.set_password(user.id, password)
    return NewUserResponse(user=_user_out(user, role, True), generated_password=generated)


@router.patch("/users/{user_id}", response_model=UserOut)
def edit_user(
    user_id: str,
    body: UserEditRequest,
    principal: Principal = Depends(require_admin),
    session_factory: sessionmaker = Depends(get_session_factory),
):
    wanted = body.model_dump(exclude_none=True)
    with session_scope(session_factory) as session:
        repo = UserRepository(session)
        try:
            current = repo.get(user_id)
        except RecordNotFoundError:
            raise HTTPException(status_code=404, detail=f"No user with id '{user_id}'.")
        changes = {key: value for key, value in wanted.items() if getattr(current, key) != value}
        if changes.get("is_blacklisted") and user_id == principal.user.id:
            raise HTTPException(status_code=409, detail="You cannot block yourself.")
        manager = changes.get("reports_to")
        if manager and not repo.exists(manager):
            raise HTTPException(status_code=422, detail=f"The approver '{manager}' does not exist.")
        updated = current
        if changes:
            updated = replace(current, **changes)
            try:
                repo.update(updated)
            except InvalidReportingChainError as error:
                raise HTTPException(status_code=422, detail=str(error))
            add_action(session, principal.user.id, "user_edited", "user", user_id, {
                "changes": {key: [getattr(current, key), value] for key, value in changes.items()},
            })
        api_role = session.get(UserModel, user_id).api_role
    return _user_out(updated, api_role, _can_sign_in(session_factory, user_id))


@router.put("/users/{user_id}/role", response_model=UserOut)
def change_role(
    user_id: str,
    body: RoleChangeRequest,
    principal: Principal = Depends(require_admin),
    session_factory: sessionmaker = Depends(get_session_factory),
):
    # Because nobody may change their own role, an administrator is always demoted by ANOTHER one, so the
    # last administrator can never be removed through the web app.
    if user_id == principal.user.id:
        raise HTTPException(status_code=409, detail="You cannot change your own administrator role.")
    with session_scope(session_factory) as session:
        model = session.get(UserModel, user_id)
        if model is None:
            raise HTTPException(status_code=404, detail=f"No user with id '{user_id}'.")
        previous = model.api_role
        if previous != body.role:
            model.api_role = body.role
            add_action(session, principal.user.id, "role_changed", "user", user_id, {
                "changes": {"api_role": [previous, body.role]},
            })
            session.flush()
        user = model.to_domain()
        api_role = model.api_role
    return _user_out(user, api_role, _can_sign_in(session_factory, user_id))


@router.post("/users/{user_id}/password", response_model=PasswordResetResponse)
def reset_password(
    user_id: str,
    body: PasswordResetRequest,
    principal: Principal = Depends(require_admin),
    session_factory: sessionmaker = Depends(get_session_factory),
    auth_service: AuthService = Depends(get_auth_service),
):
    session = session_factory()
    try:
        known = UserRepository(session).exists(user_id)
    finally:
        session.close()
    if not known:
        raise HTTPException(status_code=404, detail=f"No user with id '{user_id}'.")

    generated = None
    password = body.password
    if password is None:
        password = generated = generate_password()
    else:
        _check_password_length(password)
    auth_service.set_password(user_id, password)
    with session_scope(session_factory) as session:
        add_action(session, principal.user.id, "password_reset", "user", user_id, {"generated": generated is not None})
    return PasswordResetResponse(generated_password=generated)


# --------------------------------------------------------------- resources

@router.get("/resources", response_model=ResourceListResponse)
def list_resources(session_factory: sessionmaker = Depends(get_session_factory)):
    session = session_factory()
    try:
        resources = ResourceRepository(session).list_all()
    finally:
        session.close()
    return ResourceListResponse(count=len(resources), resources=[_resource_out(r) for r in resources])


@router.post("/resources", response_model=ResourceOut, status_code=201)
def create_resource(
    body: NewResourceRequest,
    principal: Principal = Depends(require_admin),
    session_factory: sessionmaker = Depends(get_session_factory),
):
    try:
        spec = parse_spec({"resources": [body.model_dump()]})
    except SpecError as error:
        raise HTTPException(status_code=422, detail="; ".join(error.problems))
    resource = spec.resources[0]
    try:
        with session_scope(session_factory) as session:
            ResourceRepository(session).add(resource)
            add_action(session, principal.user.id, "resource_created", "resource", resource.id, {
                "name": resource.name, "department": resource.department,
                "sensitivity": resource.sensitivity.value, "resource_type": resource.resource_type,
            })
    except DuplicateRecordError:
        raise HTTPException(status_code=409, detail=f"A resource with id '{resource.id}' already exists.")
    return _resource_out(resource)


@router.patch("/resources/{resource_id}", response_model=ResourceOut)
def edit_resource(
    resource_id: str,
    body: ResourceEditRequest,
    principal: Principal = Depends(require_admin),
    session_factory: sessionmaker = Depends(get_session_factory),
):
    wanted = body.model_dump(exclude_none=True)
    if "sensitivity" in wanted:
        wanted["sensitivity"] = Sensitivity(wanted["sensitivity"])
    with session_scope(session_factory) as session:
        repo = ResourceRepository(session)
        try:
            current = repo.get(resource_id)
        except RecordNotFoundError:
            raise HTTPException(status_code=404, detail=f"No resource with id '{resource_id}'.")
        changes = {key: value for key, value in wanted.items() if getattr(current, key) != value}
        if not changes:
            return _resource_out(current)
        updated = replace(current, **changes)
        repo.update(updated)
        add_action(session, principal.user.id, "resource_edited", "resource", resource_id, {
            "changes": {key: [_plain(getattr(current, key)), _plain(value)] for key, value in changes.items()},
        })
        return _resource_out(updated)


# ---------------------------------------------------------------- activity

@router.get("/activity", response_model=ActivityResponse)
def activity(
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    target_id: Optional[str] = Query(None, max_length=64),
    session_factory: sessionmaker = Depends(get_session_factory),
):
    actions, total = list_actions(session_factory, limit=limit, offset=offset, target_id=target_id)
    return ActivityResponse(
        count=total,
        items=[
            AdminActionOut(
                id=a.id, timestamp=a.timestamp, actor_user_id=a.actor_user_id, action=a.action,
                target_type=a.target_type, target_id=a.target_id, details=a.details,
            )
            for a in actions
        ],
    )