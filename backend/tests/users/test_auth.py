"""Sign in, sign out and the built-in accounts, through HTTP and the real startup."""

from fastapi.testclient import TestClient
import pytest
from sqlalchemy.engine import Engine
from sqlmodel import Session, select

from app.core.config import settings
from app.main import app
from app.users import security
from app.users.builtin_accounts import BUILTIN_ACCOUNTS, INITIAL_PASSWORD
from app.users.models import User

ACCOUNT_EMAILS = [account.email for account in BUILTIN_ACCOUNTS]


def login(client: TestClient, email: str, password: str = INITIAL_PASSWORD):
    """POST /api/users/login."""
    return client.post("/api/users/login", json={"email": email, "password": password})


def test_startup_creates_the_four_development_accounts(test_engine: Engine) -> None:
    """FAKE_AUTH=true seeds every account in builtin_accounts.py, the test account as ID 1."""
    with TestClient(app):
        pass
    with Session(test_engine) as session:
        users = session.exec(select(User).order_by(User.id)).all()
    assert [user.email for user in users] == ACCOUNT_EMAILS
    assert users[0].id == 1
    # Only a salted hash is stored, never the password itself.
    assert all(user.password_hash and INITIAL_PASSWORD not in user.password_hash for user in users)


@pytest.mark.parametrize("email", ACCOUNT_EMAILS)
def test_every_development_account_can_sign_in(email: str) -> None:
    """Each account signs in with its initial password and /me returns that account."""
    with TestClient(app) as client:
        response = login(client, email)
        assert response.status_code == 200
        assert response.json()["email"] == email
        assert set(response.json()) == {"id", "name", "email", "created_at"}
        cookie = response.headers["set-cookie"]
        assert security.SESSION_COOKIE_NAME in cookie
        assert "HttpOnly" in cookie and "samesite=lax" in cookie.lower()

        me = client.get("/api/users/me")
    assert me.status_code == 200
    assert me.json()["email"] == email


def test_email_is_matched_without_case_or_spaces() -> None:
    """ " JiTianJiao@Student.USM.my " signs in as jitianjiao@student.usm.my."""
    with TestClient(app) as client:
        response = login(client, "  JiTianJiao@Student.USM.my ")
    assert response.status_code == 200
    assert response.json()["email"] == "jitianjiao@student.usm.my"


@pytest.mark.parametrize(
    ("email", "password"),
    [
        ("test@taoas.local", "wrong-password"),
        ("nobody@example.com", INITIAL_PASSWORD),
    ],
)
def test_wrong_email_or_password_gets_the_same_401(email: str, password: str) -> None:
    """The message never says whether the email exists; no cookie is set."""
    with TestClient(app) as client:
        response = login(client, email, password)
        assert response.status_code == 401
        assert response.json() == {"detail": "Incorrect email or password."}
        assert "set-cookie" not in response.headers
        assert client.get("/api/users/me").status_code == 401


def test_requests_without_signing_in_are_rejected() -> None:
    """No cookie means 401, even with FAKE_AUTH=true."""
    with TestClient(app) as client:
        response = client.get("/api/users/me")
    assert response.status_code == 401
    assert response.json() == {"detail": "Not signed in"}


def test_a_changed_or_expired_cookie_is_rejected() -> None:
    """Editing the user ID in the cookie breaks the signature; old tokens expire."""
    with TestClient(app) as client:
        assert login(client, "linhuajian@student.usm.my").status_code == 200
        token = client.cookies[security.SESSION_COOKIE_NAME]
        user_id, expires, signature = token.split(".")

        client.cookies.set(security.SESSION_COOKIE_NAME, f"1.{expires}.{signature}")
        assert client.get("/api/users/me").status_code == 401

        expired = security.create_session_token(int(user_id), now=0)
        client.cookies.set(security.SESSION_COOKIE_NAME, expired)
        assert client.get("/api/users/me").status_code == 401


def test_logout_removes_the_cookie() -> None:
    """After POST /logout the next request is not signed in."""
    with TestClient(app) as client:
        assert login(client, "lingenping@student.usm.my").status_code == 200
        assert client.post("/api/users/logout").status_code == 204
        assert client.get("/api/users/me").status_code == 401


def test_without_fake_auth_no_accounts_are_created(
    test_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """FAKE_AUTH=false seeds nothing, so the initial password works nowhere."""
    monkeypatch.setattr(settings, "fake_auth", False)
    with TestClient(app) as client:
        response = client.get("/api/users/me")
    assert response.status_code == 401
    from sqlalchemy import inspect

    assert not inspect(test_engine).has_table("user_account")


def test_startup_preserves_existing_accounts(test_engine: Engine) -> None:
    """Repeated startups reuse the accounts and keep their creation time."""
    with TestClient(app) as client:
        login(client, "test@taoas.local")
        first_user = client.get("/api/users/me").json()

    with TestClient(app) as client:
        login(client, "test@taoas.local")
        assert client.get("/api/users/me").json() == first_user

    with Session(test_engine) as session:
        assert len(session.exec(select(User)).all()) == len(BUILTIN_ACCOUNTS)


def test_existing_test_account_without_password_gets_one(test_engine: Engine) -> None:
    """A database from before sign-in (test user without a hash) can sign in after startup."""
    User.metadata.create_all(test_engine)
    with Session(test_engine) as session:
        session.add(User(id=1, name="Test User", email="test@taoas.local"))
        session.commit()

    with TestClient(app) as client:
        assert login(client, "test@taoas.local").status_code == 200


def test_startup_rejects_conflicting_account(test_engine: Engine) -> None:
    """Startup must not treat an unrelated account at ID 1 as the test account."""
    User.metadata.create_all(test_engine)
    with Session(test_engine) as session:
        session.add(User(id=1, name="Other User", email="other@example.com"))
        session.commit()

    with pytest.raises(ValueError, match="requires user ID 1 to be the test account"):
        with TestClient(app):
            pass


def test_password_hashes_are_salted_and_verified() -> None:
    """Two hashes of one password differ, and only the right password matches."""
    first = security.hash_password("123456")
    second = security.hash_password("123456")
    assert first != second
    assert security.verify_password("123456", first)
    assert not security.verify_password("1234567", first)
    assert not security.verify_password("123456", None)
    assert not security.verify_password("123456", "not-a-hash")


# ----- Registration -----


def register(client: TestClient, email: str, password: str = "my-secret"):
    """POST /api/users/register."""
    return client.post("/api/users/register", json={"email": email, "password": password})


def test_register_creates_a_signed_in_normal_account(test_engine: Engine) -> None:
    """A new email gets an account named after it, is signed in, and can sign in again."""
    with TestClient(app) as client:
        response = register(client, "  New.Person@Example.com ")
        assert response.status_code == 201
        created = response.json()
        assert created["email"] == "new.person@example.com"
        assert created["name"] == "new.person"
        assert client.get("/api/users/me").json()["id"] == created["id"]
        # A new account is not an admin.
        assert client.get("/api/datasources").status_code == 403
        # Its trips list starts empty: it sees nobody else's data.
        assert client.get("/api/trips").json() == []

        client.cookies.clear()
        assert login(client, "new.person@example.com", "my-secret").status_code == 200
        assert login(client, "new.person@example.com", INITIAL_PASSWORD).status_code == 401

    with Session(test_engine) as session:
        user = session.exec(select(User).where(User.email == "new.person@example.com")).one()
        assert user.password_hash and "my-secret" not in user.password_hash


@pytest.mark.parametrize("email", ["not-an-email", "name@", "@example.com", "a b@example.com", "name@example"])
def test_register_rejects_text_that_is_not_an_email(email: str) -> None:
    """Only the format is checked; anything without name@domain.tld gets 422."""
    with TestClient(app) as client:
        response = register(client, email)
    assert response.status_code == 422
    assert "Enter an email address" in response.json()["detail"][0]["msg"]


def test_register_rejects_an_email_that_already_has_an_account() -> None:
    """Built-in or earlier registered emails (any case) give 409."""
    with TestClient(app) as client:
        assert register(client, "JinLeyan@student.usm.my").status_code == 409
        assert register(client, "someone@example.com").status_code == 201
        response = register(client, "Someone@Example.com")
    assert response.status_code == 409
    assert response.json() == {"detail": "An account with this email already exists."}


def test_register_needs_a_password() -> None:
    """An empty password is refused."""
    with TestClient(app) as client:
        assert register(client, "empty@example.com", "").status_code == 422


@pytest.mark.parametrize(
    ("email", "is_admin"),
    [
        ("jitianjiao@student.usm.my", True),
        ("linhuajian@student.usm.my", True),
        ("lingenping@student.usm.my", True),
        ("test@taoas.local", True),
        ("jinleyan@student.usm.my", False),
    ],
)
def test_admins_are_the_team_leads(email: str, is_admin: bool) -> None:
    """Data Sources is open to the accounts in ADMIN_EMAILS only."""
    with TestClient(app) as client:
        login(client, email)
        status_code = client.get("/api/datasources").status_code
    assert status_code == (200 if is_admin else 403)
