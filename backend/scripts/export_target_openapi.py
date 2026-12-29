"""Export contracts/v1/openapi.json from the v1 API schemas.

Run from backend/: python scripts/export_target_openapi.py [--check]
The running application's contract is still exported by export_openapi.py.
"""

import argparse
from copy import deepcopy
import json
from pathlib import Path
import re
import sys
from typing import Any

from pydantic import BaseModel

BACKEND_DIR = Path(__file__).resolve().parents[1]
OUTPUT_FILE = BACKEND_DIR / "contracts" / "v1" / "openapi.json"
sys.path.insert(0, str(BACKEND_DIR))

from app.budget.schemas import (  # noqa: E402
    AccommodationRecommendationRequest,
    AccommodationRecommendationsRead,
    BudgetExpenseCreate,
    BudgetExpenseRead,
    BudgetExpenseUpdate,
    BudgetEstimatePage,
    BudgetEstimateSnapshot,
    BudgetPlanInput,
    BudgetPlanRead,
    BudgetSummary,
    EstimateSnapshotRequest,
    TransportationRecommendationRequest,
    TransportationRecommendationsRead,
)
from app.core.schemas import ContractErrorResponse, ContractValidationError  # noqa: E402
from app.datasources.schemas import (  # noqa: E402
    ConnectionTestResult,
    DataSourceRead,
    DataSourceUpdate,
)
from app.destination.schemas import (  # noqa: E402
    AlternativeComparisonPage,
    AlternativeComparisonRequest,
    AlternativeComparisonSnapshot,
    AnalysisCreate,
    AnalysisPage,
    AnalysisSnapshot,
    DestinationSummarySnapshot,
    FactorCatalog,
    SuggestWeightsRequest,
    SuggestWeightsResponse,
    TripWeatherSnapshot,
)
from app.itinerary.schemas import (  # noqa: E402
    AttractionPage,
    CustomPlaceCreate,
    CustomPlaceGeocodeRequest,
    CustomPlaceGeocodeResponse,
    CustomPlaceMutationResponse,
    CustomPlaceRead,
    CustomPlaceUpdate,
    GenerateSnapshotRequest,
    ItemSnapshotCreate,
    ItemSnapshotUpdate,
    ItinerarySnapshot,
    ItineraryVersionPage,
    ReplanSnapshotRequest,
    ScheduleSaveRequest,
)
from app.journal.schemas import (  # noqa: E402
    EntrySnapshot,
    EntrySnapshotCreate,
    EntrySnapshotUpdate,
    JournalSharePage,
    JournalSnapshot,
    JournalSnapshotCreate,
    PhotoRead,
    PhotoUploadMetadata,
    PublicShareRead,
    ShareSnapshotRead,
    ShareSnapshotRequest,
)
from app.main import app  # noqa: E402
from app.trips.schemas import (  # noqa: E402
    TripContractCreate,
    TripContractRead,
    TripContractUpdate,
)


def without_null_defaults(value: Any) -> Any:
    """Ignore null-default annotations omitted by FastAPI's schema conversion."""
    if isinstance(value, dict):
        return {
            key: without_null_defaults(child)
            for key, child in value.items()
            if not (key == "default" and child is None)
        }
    if isinstance(value, list):
        return [without_null_defaults(child) for child in value]
    return value


def model_reference(model: type[BaseModel], schemas: dict[str, Any]) -> dict[str, str]:
    """Collect a module's JSON schemas and return its OpenAPI component ref."""
    definition = model.model_json_schema(ref_template="#/components/schemas/{model}")
    nested = definition.pop("$defs", {})
    nested[model.__name__] = definition
    for name, value in nested.items():
        if name in schemas and without_null_defaults(schemas[name]) != without_null_defaults(value):
            raise ValueError(f"Conflicting target schema: {name}")
        schemas[name] = value
    return {"$ref": f"#/components/schemas/{model.__name__}"}


def query_parameter(
    name: str, schema: dict[str, Any], *, required: bool = False
) -> dict[str, Any]:
    """Declare a normal query argument without inventing runtime handlers."""
    return {"name": name, "in": "query", "required": required, "schema": schema}


def pagination_parameters() -> list[dict[str, Any]]:
    """Use the common bounded, cursor-based pagination contract."""
    return [
        query_parameter("limit", {"type": "integer", "minimum": 1, "maximum": 100, "default": 20}),
        query_parameter("cursor", {"type": "string", "minLength": 1}),
    ]


def path_parameters(path: str) -> list[dict[str, Any]]:
    """Keep resource IDs positive and share credentials in their own formats."""
    parameters = []
    for name in re.findall(r"\{([^}]+)\}", path):
        if name == "share_code":
            schema = {"type": "string", "pattern": "^[A-Za-z0-9_-]{43}$"}
        elif name == "share_id":
            schema = {"type": "string", "pattern": "^shr_[a-f0-9]{32}$"}
        elif name == "public_photo_id":
            schema = {"type": "string", "pattern": "^pub_[a-f0-9]{32}$"}
        elif name == "service_name":
            schema = {"type": "string", "minLength": 1, "description": "weather, geocoding, news or routes; unknown services return 404"}
        else:
            schema = {"type": "integer", "minimum": 1}
        parameters.append({"name": name, "in": "path", "required": True, "schema": schema})
    return parameters


def add_operation(
    document: dict[str, Any],
    method: str,
    path: str,
    summary: str,
    response_model: type[BaseModel] | None = None,
    *,
    request_model: type[BaseModel] | None = None,
    status_code: int = 200,
    parameters: list[dict[str, Any]] | None = None,
    public: bool = False,
    errors: tuple[int, ...] = (404, 422),
    upload: bool = False,
    image: bool = False,
    implementation_status: str = "planned",
) -> None:
    """Build one explicitly planned operation from its owning module's DTOs.

    implementation_status is "implemented" once the running app serves it.
    """
    schemas = document["components"]["schemas"]
    response: dict[str, Any] = {"description": "Target successful response"}
    if response_model is not None:
        response["content"] = {
            "application/json": {"schema": model_reference(response_model, schemas)}
        }
    if image:
        response["content"] = {
            content_type: {"schema": {"type": "string", "format": "binary"}}
            for content_type in ("image/jpeg", "image/png", "image/webp")
        }
        response["headers"] = {
            "Cache-Control": {"schema": {"type": "string", "const": "private, no-store"}},
            "X-Content-Type-Options": {"schema": {"type": "string", "const": "nosniff"}},
        }
    responses: dict[str, Any] = {str(status_code): response}
    error_codes = set(errors)
    if not public:
        error_codes.add(401)
    for code in sorted(error_codes):
        error_schema = model_reference(
            ContractValidationError if code == 422 else ContractErrorResponse, schemas
        )
        responses[str(code)] = {
            "description": f"See the module contract for HTTP {code}",
            "content": {"application/json": {"schema": error_schema}},
        }
    operation: dict[str, Any] = {
        "tags": [path.split("/")[2]],
        "summary": summary,
        "operationId": method.lower() + "_" + re.sub(r"[^a-zA-Z0-9]+", "_", path).strip("_"),
        "x-implementation-status": implementation_status,
        "x-authentication": "public_share_capability" if public else "get_current_user",
        "responses": responses,
    }
    if public:
        response["headers"] = {
            **response.get("headers", {}),
            "Cache-Control": {"schema": {"type": "string", "const": "no-store"}},
            "Referrer-Policy": {"schema": {"type": "string", "const": "no-referrer"}},
            "X-Robots-Tag": {"schema": {"type": "string", "const": "noindex, nofollow"}},
        }
    all_parameters = path_parameters(path) + (parameters or [])
    if all_parameters:
        operation["parameters"] = all_parameters
    if request_model is not None:
        operation["requestBody"] = {
            "required": True,
            "content": {"application/json": {"schema": model_reference(request_model, schemas)}},
        }
    if upload:
        model_reference(PhotoUploadMetadata, schemas)
        upload_schema = deepcopy(schemas["PhotoUploadMetadata"])
        upload_schema["title"] = "PhotoUpload"
        upload_schema["properties"]["file"] = {
            "type": "string",
            "format": "binary",
            "description": "JPEG/PNG/WebP; max 10 MiB and 20 megapixels",
        }
        upload_schema["required"] = ["file"]
        operation["requestBody"] = {
            "required": True,
            "content": {
                "multipart/form-data": {
                    "schema": upload_schema
                }
            },
        }
    document["paths"].setdefault(path, {})[method.lower()] = operation


def prune_unused_schemas(document: dict[str, Any]) -> None:
    """Exclude legacy demonstration models that target operations do not use."""
    schemas = document["components"]["schemas"]
    used: set[str] = set()

    def visit(value: Any) -> None:
        if isinstance(value, dict):
            reference = value.get("$ref", "")
            prefix = "#/components/schemas/"
            if reference.startswith(prefix):
                name = reference.removeprefix(prefix)
                if name not in used:
                    if name not in schemas:
                        raise ValueError(f"Missing schema reference: {name}")
                    used.add(name)
                    visit(schemas[name])
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)

    visit(document["paths"])
    document["components"]["schemas"] = {name: schemas[name] for name in sorted(used)}


def build_target_openapi() -> dict[str, Any]:
    """Build the v1 API specification from module schemas and operations."""
    document = deepcopy(app.openapi())
    document["info"] = {
        "title": "TAOAS target API contract",
        "version": "1.0.0-design",
        "description": "TAOAS v1 API specification. Implementation status is recorded in x-implementation-status. See contracts/v1/README.md.",
    }
    document["x-contract-status"] = "target-design"
    document["x-source-of-truth"] = "Module schemas.py plus contracts/v1/*.md"
    for path in list(document["paths"]):
        is_business = any(path.startswith(f"/api/{module}") for module in ("destination", "budget", "itinerary", "journal"))
        if is_business and not path.endswith("/ping"):
            del document["paths"][path]
            continue
        for operation in document["paths"][path].values():
            operation["x-implementation-status"] = "implemented"
            operation["x-authentication"] = (
                "require_admin" if path.startswith("/api/datasources") else
                "public"
                if path in {"/health", "/api/users/login", "/api/users/register", "/api/users/logout"}
                or path.endswith("/ping")
                else "get_current_user"
            )

    # Infrastructure also needs the documented errors, even when its runtime
    # route decorator has not declared those responses for generated docs.
    infrastructure_errors = {
        ("/api/users/me", "get"): (401,),
        ("/api/datasources", "get"): (403,),
        ("/api/datasources/{service_name}", "patch"): (400, 403, 404, 422),
        ("/api/datasources/{service_name}/test", "post"): (403, 404, 422),
    }
    for (path, method), codes in infrastructure_errors.items():
        responses = document["paths"][path][method]["responses"]
        for code in codes:
            model = ContractValidationError if code == 422 else ContractErrorResponse
            responses[str(code)] = {
                "description": f"See shared.md for HTTP {code}",
                "content": {"application/json": {"schema": model_reference(model, document["components"]["schemas"])}},
            }

    add_operation(document, "GET", "/api/datasources", "List provider settings without exposing credentials", DataSourceRead, errors=(403,))
    document["paths"]["/api/datasources"]["get"]["responses"]["200"]["content"]["application/json"]["schema"] = {
        "type": "array", "items": model_reference(DataSourceRead, document["components"]["schemas"])
    }
    add_operation(document, "PATCH", "/api/datasources/{service_name}", "Choose a provider and manage encrypted write-only credentials", DataSourceRead, request_model=DataSourceUpdate, errors=(400, 403, 404, 422))
    add_operation(document, "POST", "/api/datasources/{service_name}/test", "Test the configured provider with its authorized credentials", ConnectionTestResult, errors=(403, 404, 422))
    for path, methods in document["paths"].items():
        if path.startswith("/api/datasources"):
            for operation in methods.values():
                operation["x-authentication"] = "require_admin"

    # Shared trip data has exactly one HTTP entry point, /api/trips.
    add_operation(document, "POST", "/api/trips", "Create an owned trip", TripContractRead, request_model=TripContractCreate, status_code=201, errors=(422,))
    add_operation(document, "GET", "/api/trips", "List owned trips, oldest first", TripContractRead, errors=())
    document["paths"]["/api/trips"]["get"]["responses"]["200"]["content"]["application/json"]["schema"] = {
        "type": "array", "items": model_reference(TripContractRead, document["components"]["schemas"])
    }
    add_operation(document, "GET", "/api/trips/{trip_id}", "Read an owned trip", TripContractRead)
    add_operation(document, "PATCH", "/api/trips/{trip_id}", "Update only supplied trip fields", TripContractRead, request_model=TripContractUpdate, errors=(404, 422))
    add_operation(document, "DELETE", "/api/trips/{trip_id}", "Delete a trip and invalidate its owned resources", status_code=204)

    add_operation(document, "GET", "/api/destination/factors", "List supported scoring factors", FactorCatalog, errors=(), implementation_status="implemented")
    add_operation(document, "POST", "/api/destination/suggest-weights", "Suggest editable factor weights", SuggestWeightsResponse, request_model=SuggestWeightsRequest, errors=(422, 503), implementation_status="implemented")
    add_operation(document, "POST", "/api/destination/analyze", "Save a destination analysis snapshot", AnalysisSnapshot, request_model=AnalysisCreate)
    add_operation(document, "GET", "/api/destination/{trip_id}/analyses", "List saved analyses", AnalysisPage, parameters=pagination_parameters())
    add_operation(document, "GET", "/api/destination/{trip_id}/analyses/{analysis_id}", "Read a historical analysis", AnalysisSnapshot)
    add_operation(document, "GET", "/api/destination/{trip_id}/summary", "Read the latest analysis summary and staleness", DestinationSummarySnapshot)
    add_operation(document, "GET", "/api/destination/{trip_id}/weather", "Read complete daily weather from an analysis snapshot", TripWeatherSnapshot, parameters=[query_parameter("analysis_id", {"type": "integer", "minimum": 1})])
    add_operation(document, "POST", "/api/destination/alternatives", "Save a comparable destination recommendation", AlternativeComparisonSnapshot, request_model=AlternativeComparisonRequest, errors=(404, 409, 422))
    add_operation(document, "GET", "/api/destination/{trip_id}/analyses/{analysis_id}/alternatives", "List comparisons for one analysis", AlternativeComparisonPage, parameters=pagination_parameters())

    add_operation(document, "POST", "/api/budget/estimate", "Save a whole-party round-trip budget estimate", BudgetEstimateSnapshot, request_model=EstimateSnapshotRequest, errors=(404, 409, 422))
    add_operation(document, "GET", "/api/budget/{trip_id}", "Read the latest saved estimate, or 404", BudgetEstimateSnapshot)
    add_operation(document, "GET", "/api/budget/{trip_id}/estimates", "List saved budget estimates", BudgetEstimatePage, parameters=pagination_parameters())
    add_operation(document, "GET", "/api/budget/{trip_id}/estimates/{estimate_id}", "Read an immutable budget estimate", BudgetEstimateSnapshot)

    add_operation(document, "POST", "/api/budget/v1/estimate", "Save a whole-party round-trip budget estimate", BudgetEstimateSnapshot, request_model=EstimateSnapshotRequest, errors=(404, 409, 422), implementation_status="implemented")
    add_operation(document, "GET", "/api/budget/v1/{trip_id}", "Read the latest saved budget estimate", BudgetEstimateSnapshot, errors=(401, 404), implementation_status="implemented")
    add_operation(document, "GET", "/api/budget/v1/{trip_id}/estimates", "List saved budget estimates", BudgetEstimatePage, parameters=pagination_parameters(), implementation_status="implemented")
    add_operation(document, "GET", "/api/budget/v1/{trip_id}/estimates/{estimate_id}", "Read an immutable budget estimate", BudgetEstimateSnapshot, implementation_status="implemented")

    add_operation(document, "POST", "/api/budget/v1/{trip_id}/plan", "Save three independent category budgets", BudgetPlanRead, request_model=BudgetPlanInput, implementation_status="implemented")
    add_operation(document, "GET", "/api/budget/v1/{trip_id}/plan", "Read category budgets", BudgetPlanRead, errors=(401, 404), implementation_status="implemented")
    add_operation(document, "POST", "/api/budget/v1/{trip_id}/expenses", "Add an income or expense", BudgetExpenseRead, request_model=BudgetExpenseCreate, status_code=201, implementation_status="implemented")
    add_operation(document, "GET", "/api/budget/v1/{trip_id}/expenses", "List a trip's ledger rows", errors=(401, 404), implementation_status="implemented")
    document["paths"]["/api/budget/v1/{trip_id}/expenses"]["get"]["responses"]["200"]["content"] = {
        "application/json": {"schema": {"type": "array", "items": model_reference(BudgetExpenseRead, document["components"]["schemas"])}}
    }
    add_operation(document, "PATCH", "/api/budget/v1/{trip_id}/expenses/{expense_id}", "Edit a trip ledger row", BudgetExpenseRead, request_model=BudgetExpenseUpdate, implementation_status="implemented")
    add_operation(document, "DELETE", "/api/budget/v1/{trip_id}/expenses/{expense_id}", "Delete a trip ledger row", status_code=204, implementation_status="implemented")
    add_operation(document, "GET", "/api/budget/v1/{trip_id}/summary", "Summarize ledger totals and remaining budgets", BudgetSummary, errors=(401, 404), implementation_status="implemented")
    add_operation(document, "POST", "/api/budget/v1/recommendations/transport", "Search flight/train fares independently", TransportationRecommendationsRead, request_model=TransportationRecommendationRequest, implementation_status="implemented")
    add_operation(document, "POST", "/api/budget/v1/recommendations/accommodation", "Search hotel/homestay listings independently", AccommodationRecommendationsRead, request_model=AccommodationRecommendationRequest, implementation_status="implemented")

    add_operation(document, "GET", "/api/itinerary/attractions", "List catalog attractions for an owned trip", AttractionPage, parameters=[query_parameter("trip_id", {"type": "integer", "minimum": 1}, required=True)] + pagination_parameters(), implementation_status="implemented")
    add_operation(document, "POST", "/api/itinerary/generate", "Save a new itinerary version, preserving locked items", ItinerarySnapshot, request_model=GenerateSnapshotRequest, errors=(404, 409, 422), implementation_status="implemented")
    add_operation(document, "POST", "/api/itinerary/{trip_id}/replan", "Release explicitly confirmed incompatible locked items and save a new itinerary version", ItinerarySnapshot, request_model=ReplanSnapshotRequest, errors=(404, 409, 422), implementation_status="implemented")
    add_operation(document, "GET", "/api/itinerary/{trip_id}", "Read the current saved itinerary", ItinerarySnapshot, implementation_status="implemented")
    add_operation(document, "PATCH", "/api/itinerary/{trip_id}/items/{item_id}", "Save an itinerary edit with version checking", ItinerarySnapshot, request_model=ItemSnapshotUpdate, errors=(404, 409, 422), implementation_status="implemented")
    add_operation(document, "POST", "/api/itinerary/{trip_id}/items", "Add one catalog attraction as a locked visit and save a new version", ItinerarySnapshot, request_model=ItemSnapshotCreate, errors=(404, 409, 422), implementation_status="implemented")
    add_operation(document, "DELETE", "/api/itinerary/{trip_id}/items/{item_id}", "Remove one visit and save a new version", ItinerarySnapshot, parameters=[query_parameter("expected_version", {"type": "integer", "minimum": 1}, required=True)], errors=(404, 409, 422), implementation_status="implemented")
    add_operation(document, "GET", "/api/itinerary/{trip_id}/versions", "List itinerary versions", ItineraryVersionPage, parameters=pagination_parameters(), implementation_status="implemented")
    add_operation(document, "GET", "/api/itinerary/{trip_id}/versions/{version}", "Read a historical itinerary version", ItinerarySnapshot, implementation_status="implemented")
    add_operation(document, "PUT", "/api/itinerary/{trip_id}/schedule", "Atomically save a reordered or batch-adjusted schedule as a single version", ItinerarySnapshot, request_model=ScheduleSaveRequest, errors=(404, 409, 422), implementation_status="implemented")
    add_operation(document, "GET", "/api/itinerary/{trip_id}/custom-places", "List custom places belonging to an owned trip", errors=(404, 422), implementation_status="implemented")
    document["paths"]["/api/itinerary/{trip_id}/custom-places"]["get"]["responses"]["200"]["content"] = {
        "application/json": {"schema": {"type": "array", "items": model_reference(CustomPlaceRead, document["components"]["schemas"])}}
    }
    add_operation(document, "POST", "/api/itinerary/{trip_id}/custom-places", "Create a reusable custom place for an owned trip", CustomPlaceRead, request_model=CustomPlaceCreate, status_code=201, errors=(404, 422), implementation_status="implemented")
    add_operation(document, "POST", "/api/itinerary/{trip_id}/custom-places/geocode", "Match Malaysia coordinates for a custom place name", CustomPlaceGeocodeResponse, request_model=CustomPlaceGeocodeRequest, errors=(404, 422), implementation_status="implemented")
    add_operation(document, "PATCH", "/api/itinerary/{trip_id}/custom-places/{place_id}", "Update a custom place definition and sync active scheduled occurrences", CustomPlaceMutationResponse, request_model=CustomPlaceUpdate, errors=(404, 409, 422), implementation_status="implemented")
    add_operation(document, "DELETE", "/api/itinerary/{trip_id}/custom-places/{place_id}", "Delete a custom place from a trip", status_code=204, errors=(404, 422), implementation_status="implemented")

    add_operation(document, "POST", "/api/journal", "Create the single journal for a trip", JournalSnapshot, request_model=JournalSnapshotCreate, status_code=201, errors=(404, 409, 422))
    add_operation(document, "GET", "/api/journal/trip/{trip_id}", "Read the owned journal", JournalSnapshot)
    add_operation(document, "POST", "/api/journal/{journal_id}/entries", "Create a private journal entry", EntrySnapshot, request_model=EntrySnapshotCreate, status_code=201)
    add_operation(document, "PATCH", "/api/journal/entries/{entry_id}", "Update supplied entry fields and reorder atomically", EntrySnapshot, request_model=EntrySnapshotUpdate)
    add_operation(document, "DELETE", "/api/journal/entries/{entry_id}", "Delete an owned entry", status_code=204)
    add_operation(document, "POST", "/api/journal/entries/{entry_id}/photos", "Upload a private photo for an owned entry", PhotoRead, status_code=201, upload=True, errors=(404, 409, 413, 415, 422, 503))
    add_operation(document, "GET", "/api/journal/photos/{photo_id}", "Read an owned private photo", image=True, errors=(404, 422, 503))
    add_operation(document, "DELETE", "/api/journal/photos/{photo_id}", "Delete a private photo; published snapshots remain until revoked", status_code=204)
    add_operation(document, "POST", "/api/journal/{journal_id}/share", "Create an anonymous share of selected content snapshots", ShareSnapshotRead, request_model=ShareSnapshotRequest, status_code=201, errors=(404, 422, 503))
    add_operation(document, "GET", "/api/journal/{journal_id}/shares", "List share management metadata without public tokens", JournalSharePage, parameters=pagination_parameters())
    add_operation(document, "DELETE", "/api/journal/share-management/{share_id}", "Revoke an owned share", status_code=204)
    add_operation(document, "GET", "/api/journal/shares/{share_code}", "Read the public content whitelist for a valid share", PublicShareRead, public=True)
    add_operation(document, "GET", "/api/journal/shares/{share_code}/photos/{public_photo_id}", "Read a photo authorized by one live share", public=True, image=True, errors=(404, 422, 503))

    prune_unused_schemas(document)
    return document


def main() -> None:
    """Write the design, or fail CI when the checked-in design is out of date."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Fail instead of rewriting a stale export")
    args = parser.parse_args()
    rendered = json.dumps(build_target_openapi(), indent=2, ensure_ascii=False) + "\n"
    if args.check:
        if not OUTPUT_FILE.exists() or OUTPUT_FILE.read_text(encoding="utf-8") != rendered:
            raise SystemExit("Target OpenAPI is stale. Run python scripts/export_target_openapi.py")
        print("Target OpenAPI is up to date")
    else:
        OUTPUT_FILE.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT_FILE.write_text(rendered, encoding="utf-8")
        print(f"Wrote {OUTPUT_FILE.relative_to(BACKEND_DIR)}")


if __name__ == "__main__":
    main()
