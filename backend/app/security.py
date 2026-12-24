import hashlib
import hmac
import secrets
import time
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
import pyotp

from app.config import settings

ALGORITHM = "HS256"


# The most bcrypt can hash. It counts bytes, and letters like "à" take two.
MAX_PASSWORD_BYTES = 72


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str) -> bool:
    encoded = password.encode()
    return len(encoded) <= MAX_PASSWORD_BYTES and bcrypt.checkpw(encoded, password_hash.encode())


# Checked when a login names an unknown user, so that it takes the same time. Matches no password.
UNKNOWN_USER_HASH = hash_password(secrets.token_urlsafe(32))


def _create_token(user_id: int, kind: str, lifetime: timedelta) -> str:
    expires = datetime.now(timezone.utc) + lifetime
    return jwt.encode({"sub": str(user_id), "type": kind, "exp": expires}, settings.jwt_secret, algorithm=ALGORITHM)


def _decode_token(token: str, kind: str) -> int:
    payload = jwt.decode(token, settings.jwt_secret, algorithms=[ALGORITHM])
    if payload.get("type") != kind:
        raise jwt.InvalidTokenError(f"Not a {kind} token")
    return int(payload["sub"])


def create_access_token(user_id: int, lifetime: timedelta = timedelta(minutes=settings.access_token_minutes)) -> str:
    return _create_token(user_id, "access", lifetime)


def decode_access_token(token: str) -> int:
    return _decode_token(token, "access")


def create_login_ticket(user_id: int, lifetime: timedelta = timedelta(minutes=5)) -> str:
    """Proof that the password was right, exchanged for tokens once the second factor is checked.

    Tokens carry their kind, so a ticket is never accepted as an access token, or the other way round.
    """
    return _create_token(user_id, "login-ticket", lifetime)


def decode_login_ticket(ticket: str) -> int:
    return _decode_token(ticket, "login-ticket")


def new_refresh_token() -> str:
    return secrets.token_urlsafe(32)


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# Two-factor authentication with an authenticator app (TOTP, RFC 6238).

TOTP_ISSUER = "VGC Lab"


def new_totp_secret() -> str:
    return pyotp.random_base32()


def totp_uri(secret: str, username: str) -> str:
    """The otpauth:// link that authenticator apps read from a QR code."""
    return pyotp.TOTP(secret).provisioning_uri(name=username, issuer_name=TOTP_ISSUER)


def accepted_totp_step(secret: str, code: str, last_step: int | None, now: float | None = None) -> int | None:
    """The 30-second time step `code` belongs to, or None if it isn't valid.

    The step before and after the current one are accepted too, for clocks that are slightly
    off. Steps at or before `last_step` are rejected, so a code can't be used twice.
    """
    totp = pyotp.TOTP(secret)
    current = int((time.time() if now is None else now) // totp.interval)
    for step in (current - 1, current, current + 1):
        if last_step is not None and step <= last_step:
            continue
        if hmac.compare_digest(totp.at(step * totp.interval), code.strip()):
            return step
    return None


# Recovery codes: single-use codes like "K7QM-2XRD" to reset the password or skip the app once.

RECOVERY_CODES = 10
# No 0/O or 1/I/L, so codes read back from paper are never ambiguous.
RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def new_recovery_codes() -> list[str]:
    def code() -> str:
        chars = "".join(secrets.choice(RECOVERY_ALPHABET) for _ in range(8))
        return f"{chars[:4]}-{chars[4:]}"
    return [code() for _ in range(RECOVERY_CODES)]


def hash_recovery_code(code: str) -> str:
    """Codes are matched without dashes, spaces or case, as people type them in different ways."""
    normalized = code.replace("-", "").replace(" ", "").upper()
    return hashlib.sha256(normalized.encode()).hexdigest()
