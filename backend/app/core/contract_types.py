"""Constrained primitives for the target API contract, not database models.

Request and response models still belong to each module's ``schemas.py``.
The running demonstration endpoints keep their existing schemas until their
module implements the target contract.
"""

from datetime import datetime, timedelta
from typing import Annotated, Literal

from pydantic import AfterValidator, AwareDatetime, Field, FiniteFloat

DataStatus = Literal["available", "unavailable"]
PositiveId = Annotated[int, Field(gt=0)]
CurrencyCode = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
NonNegativeMoney = Annotated[FiniteFloat, Field(ge=0)]
PageLimit = Annotated[int, Field(ge=1, le=100)]


def require_utc(value: datetime) -> datetime:
    """Reject naive datetimes and offsets other than UTC in public snapshots."""
    if value.utcoffset() != timedelta(0):
        raise ValueError("timestamp must be in UTC")
    return value


UtcDatetime = Annotated[AwareDatetime, AfterValidator(require_utc)]
