# Users API contract

> Current implementation reference. The [agreed target contract](v1/shared.md) defines the implementation target alongside this runtime reference. Target HTTP operations still require implementation where marked.

| Endpoint | Request | Response |
| --- | --- | --- |
| `POST /api/users/login` | `LoginRequest`: `email`, `password` | 200 `UserRead` and an HttpOnly `taoas_session` cookie (SameSite=Lax, 7 days); 401 `{"detail": "Incorrect email or password."}` for a wrong email or password (the same message for both) |
| `POST /api/users/register` | `RegisterRequest`: `email`, `password` | 201 `UserRead` and the login cookie (the new account is signed in); 422 when the email does not look like `name@domain.tld` (only the format is checked; no email is sent); 409 `{"detail": "An account with this email already exists."}` (any case) |
| `POST /api/users/logout` | none | 204, removes the cookie |
| `GET /api/users/me` | none | 200 `UserRead` of the signed-in account; 401 `{"detail": "Not signed in"}` |

`UserRead` has `id` (integer), `name` (string), `email` (string) and
`created_at` (ISO 8601 datetime). It never returns `password_hash`.

Every protected endpoint uses `Depends(get_current_user)` from `app.core.auth`,
which reads the signed login cookie and returns that account. A cookie whose
user ID was changed, or that has expired, is rejected. Passwords are stored as
salted PBKDF2-SHA256 hashes. `AUTH_SECRET_KEY` signs the cookie; when it is
empty a new random key is used at every start, so everyone signs in again
after a restart.

**Registered accounts.** A registered account is named after the part of the
email before "@", stores the email in lower case and is never an admin.

**Team accounts.** With `FAKE_AUTH=true`, startup creates the accounts in
`app/users/builtin_accounts.py`, all with the password `123456`: Test User
(`test@taoas.local`, always ID 1), Ji Tianjiao (`jitianjiao@student.usm.my`),
Lin Huajian (`linhuajian@student.usm.my`), Lin Genping
(`lingenping@student.usm.my`) and Jin Leyan (`jinleyan@student.usm.my`).
Sign-in is required either way; `FAKE_AUTH=false` only stops creating them.

**Admins.** `require_admin()` allows only accounts listed in `ADMIN_EMAILS`
(default: `jitianjiao`, `linhuajian` and `lingenping` `@student.usm.my`, and
`test@taoas.local`); everyone else, including Jin Leyan and registered
accounts, gets 403.

Public functions in `app.users.service`:

- `get_user(session: Session, user_id: int) -> UserRead | None`: look up public
  account details by ID. Returns `None` when the account does not exist.
- `authenticate(session: Session, email: str, password: str) -> UserRead | None`:
  the account when email (any case) and password match, otherwise `None`.
- `register_user(session: Session, email: str, password: str) -> UserRead`:
  creates a normal account; raises `EmailAlreadyRegisteredError` when the email
  (any case) already has one.
- `ensure_builtin_accounts(session: Session) -> None`: used by startup only when
  `FAKE_AUTH=true`; creates the missing team accounts. Existing accounts keep
  their data; one without a password gets `123456`.
- `ensure_test_user(session: Session) -> None`: used by application startup only
  when fake authentication is enabled. Creates and commits the fixed test account
  if absent. Existing account data is preserved. A conflicting account at ID 1
  causes startup to fail instead of authenticating as a different user.

Integration-lead scripts in `backend/scripts/` (currently `seed_demo.py`) may
also call `ensure_test_user()` to make sure the test account exists before
adding data for it.

The users module owns the `user_account` table. Other modules use this contract
and the authentication dependency; they must not import `users.models` or query
its table directly. `get_current_user()` returns `UserRead`, so modules only ever see the
signed-in account's ID and use it to return that account's own data.
