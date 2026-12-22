"""Team accounts and the demo account, created at every startup if missing.

Each one is a normal account: it signs in with INITIAL_PASSWORD like any
password a user sets when registering. Other people create their own account
on the sign-up page (POST /api/users/register). Use an admin account
(ADMIN_EMAILS) or the demo account to change shared settings.

The demo account (test@taoas.local) must stay first: it keeps user ID 1, which
older data and scripts (scripts/seed_demo.py) expect.
"""

from dataclasses import dataclass

# The password these accounts are created with.
INITIAL_PASSWORD = "123456"


@dataclass(frozen=True)
class BuiltinAccount:
    """One account created at startup."""

    name: str
    email: str


# The demo account. Its name and email stay as before so existing data keeps working.
TEST_ACCOUNT = BuiltinAccount(name="Test User", email="test@taoas.local")

BUILTIN_ACCOUNTS: tuple[BuiltinAccount, ...] = (
    TEST_ACCOUNT,
    BuiltinAccount(name="Ji Tianjiao", email="jitianjiao@student.usm.my"),
    BuiltinAccount(name="Lin Huajian", email="linhuajian@student.usm.my"),
    BuiltinAccount(name="Lin Genping", email="lingenping@student.usm.my"),
    BuiltinAccount(name="Jin Leyan", email="jinleyan@student.usm.my"),
)
