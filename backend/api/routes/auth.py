# backend/api/routes/auth.py

from fastapi import APIRouter, Depends, HTTPException, Request

from api.dependencies import get_auth_service, get_current_principal
from api.rate_limits import LoginGuard
from api.admin_schemas import ChangePasswordRequest, ChangePasswordResponse
from api.schemas import CurrentUserResponse, LoginRequest, TokenResponse
from auth.errors import AuthenticationError, WeakPasswordError
from auth.service import AuthService, Principal
from database.admin_actions import add_action
from database.session import session_scope

router = APIRouter(prefix="/auth", tags=["auth"])


# Plain `def`, not async: Argon2 verification is deliberately slow (tens
# to hundreds of milliseconds of CPU), so FastAPI runs it in its thread
# pool instead of blocking the event loop that serves every other request.
#
# Phase 7: failed sign-ins are counted per (client address, user id) and per client
# address (api/rate_limits.py). A client over the limit gets 429 BEFORE any password
# hashing, with the same message whether or not the user id exists.
@router.post("/login", response_model=TokenResponse)
def login(body: LoginRequest, request: Request, auth_service: AuthService = Depends(get_auth_service)):
    guard = LoginGuard(request, body.user_id)
    guard.check()
    try:
        issued = auth_service.login(body.user_id, body.password)
    except AuthenticationError:
        guard.record_failure()
        raise HTTPException(status_code=401, detail="Invalid credentials", headers={"WWW-Authenticate": "Bearer"})
    guard.record_success()
    return TokenResponse(access_token=issued.access_token, expires_in=issued.expires_in_seconds)


@router.get("/me", response_model=CurrentUserResponse)
def me(principal: Principal = Depends(get_current_principal)):
    # Deliberately not returned: blacklist status and reporting line.
    user = principal.user
    return CurrentUserResponse(
        user_id=user.id,
        name=user.name,
        department=user.department,
        role=user.role,
        clearance_level=user.clearance_level,
        api_role=principal.role,
    )


@router.post("/change-password", response_model=ChangePasswordResponse)
def change_password(
    body: ChangePasswordRequest,
    request: Request,
    principal: Principal = Depends(get_current_principal),
    auth_service: AuthService = Depends(get_auth_service),
):
    """
    Lets a signed-in user change their own password. The current password is checked first, and a wrong one
    counts against the same sign-in lockout as a failed sign-in, so a stolen token cannot be used to guess it.
    Tokens already issued stay valid until they expire (they cannot be revoked early).
    """
    user_id = principal.user.id
    guard = LoginGuard(request, user_id)
    guard.check()
    try:
        auth_service.login(user_id, body.current_password)
    except AuthenticationError:
        guard.record_failure()
        raise HTTPException(status_code=400, detail="The current password is not correct.")
    if body.new_password == body.current_password:
        raise HTTPException(status_code=422, detail="The new password must be different from the current one.")
    try:
        auth_service.set_password(user_id, body.new_password)
    except WeakPasswordError as error:
        raise HTTPException(status_code=422, detail=str(error))
    guard.record_success()
    session_factory = getattr(request.app.state, "session_factory", None)
    if session_factory is not None:
        with session_scope(session_factory) as session:
            add_action(session, user_id, "password_changed", "user", user_id, {})
    return ChangePasswordResponse(status="changed")