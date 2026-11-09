"""Shared target error shapes with no submitted values or secret context.

The target export uses these definitions. Runtime exception handlers must adopt
them when implementing the target contract; importing them does not do so.
"""

from pydantic import BaseModel, ConfigDict, Field


class ContractErrorResponse(BaseModel):
    """A readable error message without private request values."""

    model_config = ConfigDict(extra="forbid")

    detail: str


class ContractValidationIssue(BaseModel):
    """The safe subset of a FastAPI validation error, omitting input and ctx."""

    model_config = ConfigDict(extra="forbid")

    loc: list[str | int]
    msg: str
    type: str


class ContractValidationError(BaseModel):
    """Validation errors with locations and messages, never the submitted body."""

    model_config = ConfigDict(extra="forbid")

    detail: list[ContractValidationIssue] = Field(min_length=1)
