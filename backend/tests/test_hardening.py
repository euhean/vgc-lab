from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import DataError

from app.config import settings
from app.database import get_db
from app.main import app
from app.routers import auth as auth_router
from app.security import UNKNOWN_USER_HASH
from tests.conftest import register

INJECTIONS = ["' OR '1'='1", "' OR '1'='1' --", "ash' --", "' OR 1=1; DROP TABLE users; --"]


@pytest.mark.parametrize("text", INJECTIONS)
def test_sql_in_a_login_is_only_text(client: TestClient, text: str) -> None:
    register(client)
    assert client.post("/auth/login", json={"login": text, "password": "x"}).status_code == 401
    assert client.post("/auth/login", json={"login": "ash", "password": text}).status_code == 401
    assert client.post("/auth/login", json={"login": "ash", "password": "pikachu123"}).status_code == 200


def test_a_forged_forwarded_ip_does_not_dodge_the_rate_limit(client: TestClient) -> None:
    def attempt(ip: str, forged: str) -> int:
        headers = {"CF-Connecting-IP": ip, "X-Forwarded-For": forged}
        return client.post("/auth/login", json={"login": "nobody", "password": "x"}, headers=headers).status_code

    for i in range(settings.failed_logins_per_minute):
        assert attempt("203.0.113.7", f"198.51.100.{i}") == 401
    assert attempt("203.0.113.7", "198.51.100.200") == 429
    assert attempt("203.0.113.8", "198.51.100.200") == 401


def test_password_confirmation_is_rate_limited(client: TestClient, auth: dict[str, str]) -> None:
    for _ in range(settings.failed_logins_per_minute):
        assert client.post("/auth/recovery-codes", json={"password": "wrong"}, headers=auth).status_code == 400
    assert client.post("/auth/2fa/setup", json={"password": "wrong"}, headers=auth).status_code == 429


def test_passwords_bcrypt_cannot_hash_are_rejected(client: TestClient) -> None:
    user = {"username": "ash", "email": "ash@example.com"}
    response = client.post("/auth/register", json={**user, "password": "à" * 37})
    assert response.status_code == 422
    assert response.json()["detail"][0]["msg"] == "The password is too long"
    assert client.post("/auth/register", json={**user, "password": "à" * 36}).status_code == 201
    assert client.post("/auth/login", json={"login": "ash", "password": "à" * 36}).status_code == 200
    assert client.post("/auth/login", json={"login": "ash", "password": "à" * 37}).status_code == 401


def test_unknown_users_also_get_a_password_check(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    checked: list[str] = []
    monkeypatch.setattr(auth_router, "verify_password", lambda _password, hash_: checked.append(hash_) or True)
    assert client.post("/auth/login", json={"login": "nobody", "password": "x"}).status_code == 401
    assert checked == [UNKNOWN_USER_HASH]


def test_data_the_database_rejects_is_a_client_error(client: TestClient) -> None:
    # Tests run on SQLite, which accepts these values, so the PostgreSQL error is raised by hand.
    def rejecting_db() -> Iterator[None]:
        raise DataError("SELECT", {}, ValueError("NUL"))
        yield

    app.dependency_overrides[get_db] = rejecting_db
    try:
        assert client.post("/auth/login", json={"login": "a\0", "password": "x"}).status_code == 422
    finally:
        app.dependency_overrides.clear()
