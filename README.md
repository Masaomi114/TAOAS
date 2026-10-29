# TAOAS — Travel All-in-One Assistant System

A university group project with a FastAPI backend.

See [the backend setup guide](backend/README.md) to install dependencies, start
the API, and run tests. See [the frontend guide](frontend/README.md) to run the
web app (React + TypeScript) and build your module page. Read
[AGENTS.md](AGENTS.md) before contributing.

## Temporary authentication

`backend/.env.example` sets `FAKE_AUTH=true`; if the variable is not set at all,
fake authentication is off. With it on, at startup the backend creates the
development tables if needed and seeds a fixed account: ID `1`, name
`Test User`, email `test@taoas.local`. Repeated startups reuse that account.
`GET /api/users/me` returns its public details, including `created_at`, without
`password_hash`. This flag bypasses login for local development; disable it in
any environment that must require real authentication.

Set `FAKE_AUTH=false` in `backend/.env` (or the environment) and restart to make
protected endpoints return `401 Unauthorized`. Real JWT login is still a TODO.
Existing public health and ping endpoints remain available.

Other modules should inject the current user through the shared dependency:

```python
from fastapi import Depends

from app.core.auth import get_current_user
from app.users.schemas import UserRead


def protected_feature(current_user: UserRead = Depends(get_current_user)) -> str:
    """Use the authenticated account in a feature's route handler."""
    return current_user.name
```

Use this parameter in a FastAPI route handler, with that module's own response
schema. Keep `Depends(get_current_user)` when real JWT authentication arrives;
its implementation will change while callers keep receiving `UserRead`.
Do not import `users.models` or query its table from other modules. See the
[users API and service contract](backend/contracts/users.md) for public access.

Run `python -m pytest` from `backend/`. Tests use a separate temporary SQLite
database per test, including startup seeding, and never use local `taoas.db`.
