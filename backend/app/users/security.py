"""Password hashing and signed login cookies for the users module.

Only the standard library is used:
- Passwords are stored as PBKDF2-SHA256 hashes with a random salt, in the form
  "pbkdf2_sha256$<iterations>$<salt>$<hash>". The plain password is never stored.
- After login the browser gets an HttpOnly cookie holding "<user_id>.<expires>.<signature>".
  The signature is an HMAC-SHA256 of the first two parts with AUTH_SECRET_KEY,
  so a user cannot change the user ID in the cookie to become someone else.
"""

import base64
import hashlib
import hmac
import secrets
import time

from app.core.config import settings

PASSWORD_SCHEME = "pbkdf2_sha256"
# Work factor for new hashes. Tests lower it so they stay fast.
PBKDF2_ITERATIONS = 600_000

SESSION_COOKIE_NAME = "taoas_session"
# How long a login stays valid: 7 days.
SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60

# Used when AUTH_SECRET_KEY is not set: a new random key for each server start,
# which simply means everyone has to sign in again after a restart.
_FALLBACK_SECRET = secrets.token_urlsafe(32)


def _b64(data: bytes) -> str:
    """URL-safe base64 without padding."""
    return base64.urlsafe_b64encode(data).decode("ascii").rstrip("=")


def _unb64(text: str) -> bytes:
    """Reverse _b64()."""
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def hash_password(password: str) -> str:
    """Return a salted PBKDF2 hash of the password, safe to store."""
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"{PASSWORD_SCHEME}${PBKDF2_ITERATIONS}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, stored_hash: str | None) -> bool:
    """True when the password matches a hash made by hash_password()."""
    if not stored_hash:
        return False
    try:
        scheme, iterations, salt, expected = stored_hash.split("$")
        if scheme != PASSWORD_SCHEME:
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), _unb64(salt), int(iterations)
        )
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(_b64(digest), expected)


def _secret() -> bytes:
    """The key that signs login cookies."""
    return (settings.auth_secret_key or _FALLBACK_SECRET).encode("utf-8")


def _signature(payload: str) -> str:
    """HMAC-SHA256 of the payload with the secret key."""
    return _b64(hmac.new(_secret(), payload.encode("utf-8"), hashlib.sha256).digest())


def create_session_token(user_id: int, now: float | None = None) -> str:
    """A signed token that identifies the user until it expires."""
    expires = int((now if now is not None else time.time()) + SESSION_MAX_AGE_SECONDS)
    payload = f"{user_id}.{expires}"
    return f"{payload}.{_signature(payload)}"


def read_session_token(token: str | None, now: float | None = None) -> int | None:
    """Return the user ID in a valid, unexpired token, otherwise None."""
    if not token:
        return None
    parts = token.split(".")
    if len(parts) != 3:
        return None
    user_id, expires, signature = parts
    if not hmac.compare_digest(_signature(f"{user_id}.{expires}"), signature):
        return None
    try:
        if int(expires) < (now if now is not None else time.time()):
            return None
        return int(user_id)
    except ValueError:
        return None
