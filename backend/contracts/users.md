# Users API contract

> Current implementation reference. The [agreed target contract](v1/shared.md) defines the implementation target alongside this runtime reference. Target HTTP operations still require implementation where marked.

`GET /api/users/me` uses `Depends(get_current_user)` from `app.core.auth`.
It returns `UserRead`: `id` (integer), `name` (string), `email` (string), and
`created_at` (ISO 8601 datetime). It never returns `password_hash`.
With `FAKE_AUTH=true`, the account is ID 1, Test User, `test@taoas.local`.
With `FAKE_AUTH=false`, the endpoint returns HTTP 401 until JWT login is added.

Public functions in `app.users.service`:

- `get_user(session: Session, user_id: int) -> UserRead | None`: look up public
  account details by ID. Returns `None` when the account does not exist.
- `ensure_test_user(session: Session) -> None`: used by application startup only
  when fake authentication is enabled. Creates and commits the fixed test account
  if absent. Existing account data is preserved. A conflicting account at ID 1
  causes startup to fail instead of authenticating as a different user.

Integration-lead scripts in `backend/scripts/` (currently `seed_demo.py`) may
also call `ensure_test_user()` to make sure the test account exists before
adding data for it.

The users module owns the `user_account` table. Other modules use this contract
and the authentication dependency; they must not import `users.models` or query
its table directly. `get_current_user()` will keep returning `UserRead` when JWT
authentication replaces the development implementation.
