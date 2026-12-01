import time
from datetime import timedelta

import pyotp
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update

from app.database import SessionLocal
from app.models import RefreshToken, utcnow
from app.security import accepted_totp_step, create_login_ticket, decode_access_token
from tests.conftest import register

PASSWORD = "pikachu123"


def turn_on_two_factor(client: TestClient, auth: dict[str, str]) -> tuple[pyotp.TOTP, list[str]]:
    """Sets up two-factor authentication like the account page does. Returns the app and recovery codes."""
    setup = client.post("/auth/2fa/setup", json={"password": PASSWORD}, headers=auth).json()
    assert setup["uri"].startswith("otpauth://totp/VGC%20Lab:ash?secret=")
    app = pyotp.TOTP(setup["secret"])
    enabled = client.post("/auth/2fa/enable", json={"code": app.now()}, headers=auth)
    assert enabled.status_code == 200
    return app, enabled.json()["recovery_codes"]


def next_code(app: pyotp.TOTP) -> str:
    """The next 30-second window's code: the current one was already used, and the server accepts ±1 window."""
    return app.at(int(time.time()), counter_offset=1)


def password_step(client: TestClient) -> dict:
    return client.post("/auth/login", json={"login": "ash", "password": PASSWORD}).json()


def test_login_without_two_factor_returns_tokens_directly(client: TestClient, auth: dict[str, str]) -> None:
    assert "access_token" in password_step(client)
    me = client.get("/auth/me", headers=auth).json()
    assert me["two_factor_enabled"] is False and me["recovery_codes_left"] == 0


def test_two_factor_login_needs_a_code_after_the_password(client: TestClient, auth: dict[str, str]) -> None:
    app, codes = turn_on_two_factor(client, auth)
    assert len(codes) == 10
    assert client.get("/auth/me", headers=auth).json() | {"id": 0} == {
        "id": 0, "username": "ash", "email": "ash@example.com", "two_factor_enabled": True, "recovery_codes_left": 10,
    }

    challenge = password_step(client)
    assert challenge["two_factor_required"] is True and "access_token" not in challenge
    tokens = client.post("/auth/login/2fa", json={"ticket": challenge["ticket"], "code": next_code(app)})
    assert tokens.status_code == 200
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {tokens.json()['access_token']}"}).status_code == 200


def test_a_code_works_only_once(client: TestClient, auth: dict[str, str]) -> None:
    app, _ = turn_on_two_factor(client, auth)
    code = next_code(app)
    assert client.post("/auth/login/2fa", json={"ticket": password_step(client)["ticket"], "code": code}).status_code == 200
    replay = client.post("/auth/login/2fa", json={"ticket": password_step(client)["ticket"], "code": code})
    assert replay.status_code == 401


def test_codes_from_earlier_time_windows_are_rejected() -> None:
    secret = pyotp.random_base32()
    app = pyotp.TOTP(secret)
    now = 1_800_000_000
    assert accepted_totp_step(secret, app.at(now), None, now=now) == now // 30
    assert accepted_totp_step(secret, app.at(now - 30), None, now=now) == now // 30 - 1  # clock drift
    assert accepted_totp_step(secret, app.at(now - 90), None, now=now) is None  # too old
    assert accepted_totp_step(secret, app.at(now), now // 30, now=now) is None  # already used


def test_a_recovery_code_logs_in_once(client: TestClient, auth: dict[str, str]) -> None:
    _, codes = turn_on_two_factor(client, auth)
    typed = codes[0].lower().replace("-", " ")  # matched however it's typed
    assert client.post("/auth/login/2fa", json={"ticket": password_step(client)["ticket"], "code": typed}).status_code == 200
    again = client.post("/auth/login/2fa", json={"ticket": password_step(client)["ticket"], "code": codes[0]})
    assert again.status_code == 401
    assert client.get("/auth/me", headers=auth).json()["recovery_codes_left"] == 9


def test_tickets_and_access_tokens_are_not_interchangeable(client: TestClient, auth: dict[str, str]) -> None:
    app, _ = turn_on_two_factor(client, auth)
    ticket = password_step(client)["ticket"]
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {ticket}"}).status_code == 401
    access = auth["Authorization"].removeprefix("Bearer ")
    assert client.post("/auth/login/2fa", json={"ticket": access, "code": next_code(app)}).status_code == 401
    expired = create_login_ticket(decode_access_token(access), lifetime=timedelta(seconds=-1))
    assert client.post("/auth/login/2fa", json={"ticket": expired, "code": next_code(app)}).status_code == 401


def test_wrong_codes_are_rate_limited(client: TestClient, auth: dict[str, str]) -> None:
    turn_on_two_factor(client, auth)
    ticket = password_step(client)["ticket"]
    statuses = [client.post("/auth/login/2fa", json={"ticket": ticket, "code": "000000"}).status_code for _ in range(11)]
    assert statuses[:10] == [401] * 10
    assert statuses[10] == 429


def test_setup_needs_the_password_and_enabling_needs_a_valid_code(client: TestClient, auth: dict[str, str]) -> None:
    assert client.post("/auth/2fa/setup", json={"password": "wrong-password"}, headers=auth).status_code == 400
    client.post("/auth/2fa/setup", json={"password": PASSWORD}, headers=auth)
    assert client.post("/auth/2fa/enable", json={"code": "123456"}, headers=auth).status_code == 400
    # Until a code confirms the app, logins don't ask for one.
    assert "access_token" in password_step(client)


def test_disabling_needs_a_code(client: TestClient, auth: dict[str, str]) -> None:
    app, _ = turn_on_two_factor(client, auth)
    assert client.post("/auth/2fa/disable", json={"code": "000000"}, headers=auth).status_code == 400
    assert client.post("/auth/2fa/disable", json={"code": next_code(app)}, headers=auth).status_code == 204
    assert "access_token" in password_step(client)
    # Recovery codes stay valid for password resets.
    assert client.get("/auth/me", headers=auth).json()["recovery_codes_left"] == 10


def test_recovery_codes_reset_the_password_and_end_every_session(client: TestClient, auth: dict[str, str]) -> None:
    codes = client.post("/auth/recovery-codes", json={"password": PASSWORD}, headers=auth).json()["recovery_codes"]
    refresh = password_step(client)["refresh_token"]

    reset = {"login": "ash@example.com", "recovery_code": codes[3], "new_password": "charizard99"}
    assert client.post("/auth/recover", json=reset).status_code == 204
    assert client.post("/auth/login", json={"login": "ash", "password": PASSWORD}).status_code == 401
    assert client.post("/auth/login", json={"login": "ash", "password": "charizard99"}).status_code == 200
    assert client.post("/auth/refresh", json={"refresh_token": refresh}).status_code == 401
    # Single use.
    assert client.post("/auth/recover", json=reset).status_code == 400


def test_recovery_gives_the_same_answer_for_unknown_users_and_wrong_codes(client: TestClient, auth: dict[str, str]) -> None:
    client.post("/auth/recovery-codes", json={"password": PASSWORD}, headers=auth)
    wrong_code = client.post("/auth/recover", json={"login": "ash", "recovery_code": "AAAA-AAAA", "new_password": "x" * 8})
    no_user = client.post("/auth/recover", json={"login": "nobody", "recovery_code": "AAAA-AAAA", "new_password": "x" * 8})
    assert wrong_code.status_code == no_user.status_code == 400
    assert wrong_code.json() == no_user.json()


def test_new_recovery_codes_replace_the_old_ones(client: TestClient, auth: dict[str, str]) -> None:
    old = client.post("/auth/recovery-codes", json={"password": PASSWORD}, headers=auth).json()["recovery_codes"]
    client.post("/auth/recovery-codes", json={"password": PASSWORD}, headers=auth)
    reset = {"login": "ash", "recovery_code": old[0], "new_password": "charizard99"}
    assert client.post("/auth/recover", json=reset).status_code == 400
    assert client.post("/auth/recovery-codes", json={"password": "wrong"}, headers=auth).status_code == 400


def test_logging_in_deletes_the_users_expired_refresh_tokens(client: TestClient) -> None:
    register(client)
    register(client, "gary", "gary@example.com")
    with SessionLocal() as db:
        db.execute(update(RefreshToken).values(expires_at=utcnow() - timedelta(seconds=1)))
        db.commit()
    password_step(client)
    with SessionLocal() as db:
        count = lambda user_id: db.scalar(select(func.count()).select_from(RefreshToken).where(RefreshToken.user_id == user_id))  # noqa: E731
        assert count(1) == 1  # ash: only the new token is left
        assert count(2) == 1  # gary's expired token goes when gary next logs in or refreshes
