"""Helpers shared by the module contract tests."""

from typing import Any

from pydantic import BaseModel


def assert_matches_schema(data: Any, schema: type[BaseModel]) -> BaseModel:
    """Check that a JSON object has exactly the schema's fields and valid values.

    Returns the validated model so tests can read typed values from it.
    """
    assert isinstance(data, dict), f"expected a JSON object, got {data!r}"
    assert set(data) == set(schema.model_fields), "response fields differ from schema"
    return schema.model_validate(data)
