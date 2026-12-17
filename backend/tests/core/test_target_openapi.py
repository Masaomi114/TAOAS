"""Check the target design's cross-module safety and reproducible export."""

from collections.abc import Iterator
import json
from pathlib import Path
import re
from typing import Any

from pydantic import ValidationError
import pytest

from app.core.schemas import ContractValidationError
from app.journal.schemas import PhotoUploadMetadata
from app.main import app
from scripts.export_target_openapi import build_target_openapi

CONTRACT_FILE = Path(__file__).resolve().parents[2] / "contracts" / "v1" / "openapi.json"


def references(value: Any) -> Iterator[str]:
    """Walk local references without needing a server or network validator."""
    if isinstance(value, dict):
        if "$ref" in value:
            yield value["$ref"]
        for child in value.values():
            yield from references(child)
    elif isinstance(value, list):
        for child in value:
            yield from references(child)


def test_target_export_matches_models() -> None:
    """A schema change must update the artifact consumed by the whole team."""
    saved = json.loads(CONTRACT_FILE.read_text(encoding="utf-8"))
    assert saved == build_target_openapi(), "Run python scripts/export_target_openapi.py"


def test_target_generation_leaves_running_application_unchanged() -> None:
    """Exporting the v1 specification leaves application routes unchanged."""
    routes_before = list(app.routes)
    running_before = app.openapi()
    target = build_target_openapi()
    assert list(app.routes) == routes_before
    assert app.openapi() == running_before
    assert "/api/journal/shares/{share_code}" not in running_before["paths"]
    assert "/api/journal/shares/{share_code}" in target["paths"]
    assert target["x-contract-status"] == "target-design"


def test_target_has_no_dangling_schema_references() -> None:
    """Nested module models must remain usable by OpenAPI and TS generators."""
    document = build_target_openapi()
    for reference in references(document):
        assert reference.startswith("#/components/schemas/")
        assert reference.rsplit("/", 1)[-1] in document["components"]["schemas"]


def test_target_path_templates_and_operation_ids_are_unique() -> None:
    """OpenAPI treats /shares/{id} and /shares/{code} as conflicting templates."""
    document = build_target_openapi()
    templates = [re.sub(r"\{[^}]+\}", "{}", path) for path in document["paths"]]
    assert len(templates) == len(set(templates))
    operation_ids = [
        operation["operationId"]
        for path in document["paths"].values()
        for operation in path.values()
    ]
    assert len(operation_ids) == len(set(operation_ids))


def test_target_errors_and_no_content_responses_are_explicit() -> None:
    """Clients need ownership, version and upload failures as well as success DTOs."""
    document = build_target_openapi()
    paths = document["paths"]
    assert "401" in paths["/api/users/me"]["get"]["responses"]
    assert {"400", "403", "404", "422"} <= paths["/api/datasources/{service_name}"]["patch"]["responses"].keys()
    assert "409" in paths["/api/itinerary/generate"]["post"]["responses"]
    assert "409" in paths["/api/budget/estimate"]["post"]["responses"]
    assert "409" in paths["/api/budget/v1/estimate"]["post"]["responses"]
    for spec in (app.openapi(), document):
        request_schema = spec["components"]["schemas"]["EstimateSnapshotRequest"]
        assert "expected_currency" in request_schema["properties"]
        assert request_schema["required"] == ["trip_id"]
    assert "409" in app.openapi()["paths"]["/api/budget/v1/estimate"]["post"]["responses"]
    upload_errors = paths["/api/journal/entries/{entry_id}/photos"]["post"]["responses"]
    assert {"413", "415", "503"} <= upload_errors.keys()
    for path in paths.values():
        for operation in path.values():
            assert "x-implementation-status" in operation
            if "204" in operation["responses"]:
                assert "content" not in operation["responses"]["204"]


def test_public_share_graph_excludes_private_models_and_fields() -> None:
    """A future implementation cannot reuse owner DTOs for anonymous sharing."""
    document = build_target_openapi()
    response = document["paths"]["/api/journal/shares/{share_code}"]["get"]["responses"]["200"]
    schema_ref = response["content"]["application/json"]["schema"]["$ref"]
    pending = [schema_ref.rsplit("/", 1)[-1]]
    visited: set[str] = set()
    private_names = {"notes", "photo_paths", "file_path", "user_id", "trip_id", "journal_id", "entry_id", "itinerary_item_id"}
    while pending:
        name = pending.pop()
        if name in visited:
            continue
        visited.add(name)
        schema = document["components"]["schemas"][name]
        assert not private_names.intersection(schema.get("properties", {}))
        assert schema.get("additionalProperties") is False
        pending.extend(reference.rsplit("/", 1)[-1] for reference in references(schema))


@pytest.mark.parametrize("path", [
    "/api/journal/shares/{share_code}",
    "/api/journal/shares/{share_code}/photos/{public_photo_id}",
])
def test_public_share_responses_prevent_caching_and_referrer_leaks(path: str) -> None:
    """Revocable capability URLs must not be made permanent by cache defaults."""
    operation = build_target_openapi()["paths"][path]["get"]
    assert operation["x-authentication"] == "public_share_capability"
    headers = operation["responses"]["200"]["headers"]
    assert headers["Cache-Control"]["schema"]["const"] == "no-store"
    assert headers["Referrer-Policy"]["schema"]["const"] == "no-referrer"
    assert "X-Robots-Tag" in headers


def test_upload_caption_is_derived_from_module_metadata_schema() -> None:
    """Do not silently drift from the journal model when metadata limits change."""
    operation = build_target_openapi()["paths"]["/api/journal/entries/{entry_id}/photos"]["post"]
    schema = operation["requestBody"]["content"]["multipart/form-data"]["schema"]
    metadata = PhotoUploadMetadata.model_json_schema()
    assert schema["properties"]["caption"] == metadata["properties"]["caption"]
    assert schema["required"] == ["file"]
    assert schema["properties"]["file"]["format"] == "binary"


def test_target_validation_errors_cannot_serialize_submitted_secrets() -> None:
    """Keep FastAPI locations/messages without its optional input and context echo."""
    issue = {"loc": ["body", "notes"], "msg": "Invalid field", "type": "value_error"}
    assert ContractValidationError(detail=[issue]).detail[0].loc == ["body", "notes"]
    for extra in ({"input": "private notes"}, {"ctx": {"token": "secret"}}):
        with pytest.raises(ValidationError):
            ContractValidationError(detail=[{**issue, **extra}])


def test_target_history_pagination_is_bounded() -> None:
    """Every new history list must share the same safe pagination limits."""
    document = build_target_openapi()
    for operations in document["paths"].values():
        for operation in operations.values():
            parameters = {item["name"]: item for item in operation.get("parameters", [])}
            if "cursor" in parameters:
                limit = parameters["limit"]["schema"]
                assert (limit["minimum"], limit["maximum"], limit["default"]) == (1, 100, 20)


def test_documented_json_examples_are_parseable() -> None:
    """API consumers should be able to copy examples as real JSON."""
    for document in CONTRACT_FILE.parent.glob("*.md"):
        examples = re.findall(r"```json\s*\n(.*?)```", document.read_text(encoding="utf-8"), re.DOTALL)
        for example in examples:
            try:
                json.loads(example)
            except json.JSONDecodeError as error:
                pytest.fail(f"Invalid JSON example in {document.name}: {error}")
