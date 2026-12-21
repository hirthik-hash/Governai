# backend/api/admin_schemas.py

"""Request and response models for the administration routes and the password change (Phase 9)."""

from typing import Annotated, Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

ID_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$"
OPTIONAL_ID_PATTERN = r"^([A-Za-z0-9][A-Za-z0-9._-]{0,63})?$"

# Names and titles are trimmed. Passwords are never trimmed, so they use a plain str.
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
SensitivityName = Literal["public", "internal", "restricted", "top_secret"]
RoleName = Literal["user", "admin"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class UserOut(BaseModel):
    id: str
    name: str
    department: str
    role: str                # the job title
    clearance_level: int
    is_blacklisted: bool
    reports_to: str          # the approver's id, "" if none
    api_role: str            # "user" or "admin"
    can_sign_in: bool


class UserListResponse(BaseModel):
    count: int
    users: list[UserOut]


class NewUserRequest(_Strict):
    id: str = Field(pattern=ID_PATTERN)
    name: Text
    department: Text
    role: Text
    clearance_level: int = Field(ge=0, le=5)
    reports_to: str = Field(default="", pattern=OPTIONAL_ID_PATTERN)
    is_blacklisted: bool = False
    admin: bool = False
    password: Optional[str] = Field(default=None, max_length=128)    # None: one is generated and returned once


class NewUserResponse(BaseModel):
    user: UserOut
    generated_password: Optional[str]


class UserEditRequest(_Strict):
    name: Optional[Text] = None
    department: Optional[Text] = None
    role: Optional[Text] = None
    clearance_level: Optional[int] = Field(default=None, ge=0, le=5)
    reports_to: Optional[str] = Field(default=None, pattern=OPTIONAL_ID_PATTERN)   # "" clears the approver
    is_blacklisted: Optional[bool] = None

    @model_validator(mode="after")
    def _something_to_change(self):
        if all(getattr(self, name) is None for name in type(self).model_fields):
            raise ValueError("Send at least one field to change.")
        return self


class RoleChangeRequest(_Strict):
    role: RoleName


class PasswordResetRequest(_Strict):
    password: Optional[str] = Field(default=None, max_length=128)    # None: one is generated and returned once


class PasswordResetResponse(BaseModel):
    generated_password: Optional[str]


class ResourceOut(BaseModel):
    id: str
    name: str
    department: str
    sensitivity: str
    resource_type: str
    required_clearance: int


class ResourceListResponse(BaseModel):
    count: int
    resources: list[ResourceOut]


class NewResourceRequest(_Strict):
    id: str = Field(pattern=ID_PATTERN)
    name: Text
    department: Text
    sensitivity: SensitivityName
    resource_type: Text


class ResourceEditRequest(_Strict):
    name: Optional[Text] = None
    department: Optional[Text] = None
    sensitivity: Optional[SensitivityName] = None
    resource_type: Optional[Text] = None

    @model_validator(mode="after")
    def _something_to_change(self):
        if all(getattr(self, name) is None for name in type(self).model_fields):
            raise ValueError("Send at least one field to change.")
        return self


class AdminActionOut(BaseModel):
    id: int
    timestamp: str
    actor_user_id: str
    action: str
    target_type: str
    target_id: str
    details: dict[str, Any]


class ActivityResponse(BaseModel):
    count: int               # how many actions match in total, not just on this page
    items: list[AdminActionOut]


class ChangePasswordRequest(_Strict):
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=1, max_length=128)


class ChangePasswordResponse(BaseModel):
    status: str