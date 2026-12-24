import re
from datetime import timedelta

import jwt
from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import delete, or_, select, update

from app.config import settings
from app.deps import DB, CurrentUser
from app.models import RecoveryCode, RefreshToken, User, utcnow
from app.rate_limit import RateLimiter
from app.schemas import (
    CodeIn,
    LoginRequest,
    PasswordConfirmation,
    RecoverRequest,
    RecoveryCodesOut,
    RefreshRequest,
    Token,
    TwoFactorChallenge,
    TwoFactorLogin,
    TwoFactorSetupOut,
    UserCreate,
    UserOut,
)
from app.security import (
    UNKNOWN_USER_HASH,
    accepted_totp_step,
    create_access_token,
    create_login_ticket,
    decode_login_ticket,
    hash_password,
    hash_recovery_code,
    hash_refresh_token,
    new_recovery_codes,
    new_refresh_token,
    new_totp_secret,
    totp_uri,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])

# Failed passwords, codes and recovery attempts all count towards the same per-IP limit.
login_limiter = RateLimiter(limit=settings.failed_logins_per_minute, window=60)


def client_ip(request: Request) -> str:
    """The visitor's IP. Render sits behind Cloudflare, which always sets CF-Connecting-IP itself.

    X-Forwarded-For isn't safe here: visitors can send their own, and so dodge the rate limit.
    Without Cloudflare in front (locally), it's the address of the connection.
    """
    host = request.client.host if request.client else "unknown"
    return request.headers.get("CF-Connecting-IP", host)


def check_not_blocked(request: Request) -> str:
    """The client's IP, after checking it hasn't failed too often: answers 429 if it has."""
    ip = client_ip(request)
    if login_limiter.blocked(ip):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many failed attempts, try again later",
            headers={"Retry-After": str(login_limiter.retry_after(ip))},
        )
    return ip


def issue_tokens(db: DB, user_id: int) -> Token:
    """Creates a short-lived access token and a stored, single-use refresh token.

    Also deletes the user's expired refresh tokens, so the table only keeps live sessions.
    Revoked but unexpired ones stay: reuse detection needs them (see /refresh).
    """
    db.execute(delete(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.expires_at <= utcnow()))
    refresh_token = new_refresh_token()
    db.add(RefreshToken(
        user_id=user_id,
        token_hash=hash_refresh_token(refresh_token),
        expires_at=utcnow() + timedelta(days=settings.refresh_token_days),
    ))
    db.commit()
    return Token(access_token=create_access_token(user_id), refresh_token=refresh_token)


def revoke_all(db: DB, user_id: int) -> None:
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register(data: UserCreate, db: DB) -> User:
    taken = db.scalar(select(User).where(or_(User.username == data.username, User.email == data.email)))
    if taken:
        raise HTTPException(status.HTTP_409_CONFLICT, "Username or email already registered")
    user = User(username=data.username, email=data.email, password_hash=hash_password(data.password))
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def find_user(db: DB, login: str) -> User | None:
    return db.scalar(select(User).where(or_(User.username == login, User.email == login)))


def use_second_factor(db: DB, user: User, code: str) -> bool:
    """Checks a 6-digit app code or a recovery code, and uses it up. Doesn't commit."""
    if re.fullmatch(r"\s*\d{6}\s*", code):
        if not user.two_factor_enabled or user.totp_secret is None:
            return False
        step = accepted_totp_step(user.totp_secret, code, user.totp_last_step)
        if step is None:
            return False
        user.totp_last_step = step
        return True
    return use_recovery_code(db, user, code)


def use_recovery_code(db: DB, user: User, code: str) -> bool:
    """Deletes the user's recovery code if it matches. Doesn't commit."""
    result = db.execute(
        delete(RecoveryCode).where(RecoveryCode.user_id == user.id, RecoveryCode.code_hash == hash_recovery_code(code))
    )
    return result.rowcount == 1


def replace_recovery_codes(db: DB, user: User) -> list[str]:
    """New codes for the user; the old ones stop working. Only the hashes are stored."""
    codes = new_recovery_codes()
    db.execute(delete(RecoveryCode).where(RecoveryCode.user_id == user.id))
    db.add_all(RecoveryCode(user_id=user.id, code_hash=hash_recovery_code(c)) for c in codes)
    db.commit()
    return codes


def require_password(user: User, password: str, request: Request) -> None:
    """Sensitive account changes ask for the password again, so a stolen session isn't enough.

    Rate limited like logins, so a stolen session can't be used to guess the password either.
    """
    ip = check_not_blocked(request)
    if not verify_password(password, user.password_hash):
        login_limiter.record(ip)
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Wrong password")


@router.post("/login", response_model=Token | TwoFactorChallenge)
def login(data: LoginRequest, db: DB, request: Request) -> Token | TwoFactorChallenge:
    """Checks the password. With two-factor authentication on, answers with a ticket for the code step.

    Slows down password guessing: after too many failed attempts from one IP, answers 429.
    Only failed attempts count, so retrying a correct login never locks anyone out.
    """
    ip = check_not_blocked(request)
    user = find_user(db, data.login)
    # Unknown users take as long as wrong passwords, so timing doesn't tell who has an account.
    password_ok = verify_password(data.password, user.password_hash if user else UNKNOWN_USER_HASH)
    if user is None or not password_ok:
        login_limiter.record(ip)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong username/email or password")
    if user.two_factor_enabled:
        return TwoFactorChallenge(ticket=create_login_ticket(user.id))
    return issue_tokens(db, user.id)


@router.post("/login/2fa", response_model=Token)
def login_second_factor(data: TwoFactorLogin, db: DB, request: Request) -> Token:
    """Second login step: a code from the authenticator app, or a recovery code, with the ticket."""
    ip = check_not_blocked(request)
    try:
        user = db.get(User, decode_login_ticket(data.ticket))
    except jwt.PyJWTError:
        user = None
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "The login expired, log in again")
    if not use_second_factor(db, user, data.code):
        login_limiter.record(ip)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong or already used code")
    return issue_tokens(db, user.id)


@router.post("/recover", status_code=status.HTTP_204_NO_CONTENT)
def recover(data: RecoverRequest, db: DB, request: Request) -> Response:
    """Forgotten password: sets a new one with a recovery code, and logs out every session."""
    ip = check_not_blocked(request)
    user = find_user(db, data.login)
    if user is None or not use_recovery_code(db, user, data.recovery_code):
        login_limiter.record(ip)
        # The same answer either way, so this can't be used to find out who has an account.
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Wrong username/email or recovery code")
    user.password_hash = hash_password(data.new_password)
    revoke_all(db, user.id)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/recovery-codes", response_model=RecoveryCodesOut)
def generate_recovery_codes(
    data: PasswordConfirmation, db: DB, user: CurrentUser, request: Request
) -> RecoveryCodesOut:
    """New recovery codes, replacing the old ones. They are only shown this once."""
    require_password(user, data.password, request)
    return RecoveryCodesOut(recovery_codes=replace_recovery_codes(db, user))


@router.post("/2fa/setup", response_model=TwoFactorSetupOut)
def setup_two_factor(
    data: PasswordConfirmation, db: DB, user: CurrentUser, request: Request
) -> TwoFactorSetupOut:
    """Starts two-factor setup with a new secret. It only takes effect once confirmed with a code."""
    require_password(user, data.password, request)
    if user.two_factor_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, "Two-factor authentication is already on")
    user.totp_secret = new_totp_secret()
    user.totp_last_step = None
    db.commit()
    return TwoFactorSetupOut(secret=user.totp_secret, uri=totp_uri(user.totp_secret, user.username))


@router.post("/2fa/enable", response_model=RecoveryCodesOut)
def enable_two_factor(data: CodeIn, db: DB, user: CurrentUser) -> RecoveryCodesOut:
    """Turns two-factor on once a code proves the app is set up, and issues new recovery codes."""
    if user.two_factor_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, "Two-factor authentication is already on")
    if user.totp_secret is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Start the setup first")
    step = accepted_totp_step(user.totp_secret, data.code, user.totp_last_step)
    if step is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Wrong code: check the app's clock and try the next one")
    user.two_factor_enabled = True
    user.totp_last_step = step
    return RecoveryCodesOut(recovery_codes=replace_recovery_codes(db, user))


@router.post("/2fa/disable", status_code=status.HTTP_204_NO_CONTENT)
def disable_two_factor(data: CodeIn, db: DB, user: CurrentUser, request: Request) -> Response:
    """Turns two-factor off with a current code or a recovery code. Remaining recovery codes stay valid.

    Rate limited like logins, so a stolen session can't try every code to switch it off.
    """
    ip = check_not_blocked(request)
    if not user.two_factor_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, "Two-factor authentication is already off")
    if not use_second_factor(db, user, data.code):
        login_limiter.record(ip)
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Wrong or already used code")
    user.two_factor_enabled = False
    user.totp_secret = None
    user.totp_last_step = None
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/refresh", response_model=Token)
def refresh(data: RefreshRequest, db: DB) -> Token:
    """Exchanges a refresh token for a new pair. The old refresh token stops working."""
    invalid = HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired refresh token")
    token = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == hash_refresh_token(data.refresh_token)))
    if token is None:
        raise invalid
    if token.revoked_at is not None:
        # A used token came back: it may have been stolen, so end every session of this user.
        revoke_all(db, token.user_id)
        db.commit()
        raise invalid
    if token.expires_at <= utcnow():
        raise invalid
    token.revoked_at = utcnow()
    return issue_tokens(db, token.user_id)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(data: RefreshRequest, db: DB) -> Response:
    """Revokes a refresh token. Access tokens expire on their own within minutes."""
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.token_hash == hash_refresh_token(data.refresh_token), RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser) -> User:
    return user
