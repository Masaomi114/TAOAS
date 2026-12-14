"""Development accounts created at startup when FAKE_AUTH=true.

These are test accounts for local development and demos only. They are never
created when FAKE_AUTH is false (for example on a real deployment).
Every account signs in with DEV_PASSWORD.

The test account must stay first: it keeps user ID 1, which older test data
and scripts (scripts/seed_demo.py) expect.
"""

from dataclasses import dataclass

# Shared password of every development account.
DEV_PASSWORD = "123456"


@dataclass(frozen=True)
class DevAccount:
    """One development account."""

    name: str
    email: str


TEST_ACCOUNT = DevAccount(name="Test User", email="test@taoas.local")

DEV_ACCOUNTS: tuple[DevAccount, ...] = (
    TEST_ACCOUNT,
    DevAccount(name="Ji Tianjiao", email="jitianjiao@student.usm.my"),
    DevAccount(name="Lin Huajian", email="linhuajian@student.usm.my"),
    DevAccount(name="Lin Genping", email="lingenping@student.usm.my"),
)
