from datetime import datetime
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field
from pydantic_core import PydanticCustomError

from app.security import MAX_PASSWORD_BYTES


def check_password_bytes(password: str) -> str:
    if len(password.encode()) > MAX_PASSWORD_BYTES:
        raise PydanticCustomError("password_too_long", "The password is too long")
    return password


NewPassword = Annotated[str, Field(min_length=8, max_length=MAX_PASSWORD_BYTES), AfterValidator(check_password_bytes)]


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_]+$")
    email: EmailStr
    password: NewPassword


class LoginRequest(BaseModel):
    login: str = Field(description="Username or email")
    password: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    email: str
    two_factor_enabled: bool
    recovery_codes_left: int


class Token(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class RefreshRequest(BaseModel):
    refresh_token: str


class TwoFactorChallenge(BaseModel):
    """The password was right, but the account also needs a code: send it with the ticket."""

    two_factor_required: Literal[True] = True
    ticket: str = Field(description="Short-lived proof of the password, for POST /auth/login/2fa")


class TwoFactorLogin(BaseModel):
    ticket: str
    code: str = Field(description="6-digit code from the authenticator app, or a recovery code", max_length=32)


class PasswordConfirmation(BaseModel):
    password: str


class CodeIn(BaseModel):
    code: str = Field(max_length=32)


class TwoFactorSetupOut(BaseModel):
    secret: str = Field(description="For typing into the app by hand")
    uri: str = Field(description="otpauth:// link to show as a QR code")


class RecoveryCodesOut(BaseModel):
    recovery_codes: list[str] = Field(description="Shown once: only their hashes are stored")


class RecoverRequest(BaseModel):
    login: str = Field(description="Username or email")
    recovery_code: str = Field(max_length=32)
    new_password: NewPassword


class TeamIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    format: str = Field(default="gen9vgc", max_length=32)
    paste: str = Field(default="", max_length=20_000)


class TeamOut(TeamIn):
    model_config = ConfigDict(from_attributes=True)

    id: int
    share_id: str | None
    updated_at: datetime


class SharedTeamOut(BaseModel):
    """What anyone with a share link can see: no ids or emails."""

    name: str
    format: str
    paste: str
    owner: str
    updated_at: datetime


class UsageReportOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    format: str
    month: str = Field(description="YYYY-MM")
    rating: int = Field(description="Smogon's rating cutoff")
    battles: int
    loaded_at: datetime


class UsageEntry(BaseModel):
    id: str = Field(description="Showdown id, e.g. 'sitrusberry', or a spread 'Careful:252/4/0/0/252/0'")
    share: float = Field(description="Share of this Pokémon's sets that have it (0-1)")


class UsagePokemonOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    rank: int
    species: str
    usage: float = Field(description="Share of teams that use it (0-1)")
    sets: dict[str, list[UsageEntry]] = Field(
        description="Most common moves, items, abilities, spreads and Tera types, most common first"
    )


class UsageReportDetail(UsageReportOut):
    pokemon: list[UsagePokemonOut]


class SimulationIn(BaseModel):
    team_id: int
    opponent_team_id: int
    games: int = Field(default=100, ge=1, le=500)


class SimulationOut(BaseModel):
    games: int
    wins: int
    losses: int
    ties: int
    win_rate: float = Field(description="Share of games won (0-1)")
    win_rate_low: float = Field(description="Lower bound of the 95% confidence interval")
    win_rate_high: float = Field(description="Upper bound of the 95% confidence interval")
