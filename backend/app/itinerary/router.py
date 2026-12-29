"""HTTP endpoints for the itinerary module (contracts/v1/itinerary.md)."""

from fastapi import APIRouter, Depends, HTTPException, Path, Query, Response, status
from sqlmodel import Session

from app.core.auth import get_current_user
from app.core.db import get_session
from app.itinerary import service
from app.itinerary.schemas import (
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
    PingResponse,
    ReplanSnapshotRequest,
    ScheduleSaveRequest,
)
from app.trips.schemas import TripRead
from app.trips.service import (
    UnsupportedDestinationError,
    get_trip_for_user,
    get_trip_snapshot_for_user,
)
from app.users.schemas import UserRead

router = APIRouter(prefix="/api/itinerary", tags=["itinerary"])

TRIP_NOT_FOUND = "Trip not found"
VERSION_NOT_FOUND = "Itinerary version not found"


def get_trip_or_404(session: Session, trip_id: int, user: UserRead) -> TripRead:
    """Return the user's trip, or stop the request with 404."""
    trip = get_trip_for_user(session, trip_id, user.id)
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return trip


def validation_error(location: list[str | int], message: str) -> HTTPException:
    """A 422 error in the same shape as FastAPI's own validation errors."""
    return HTTPException(
        status_code=422,
        detail=[{"type": "value_error", "loc": location, "msg": message}],
    )


def conflict(message: str) -> HTTPException:
    """A 409 error with the contract's detail text."""
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail=message)


@router.get("/ping", response_model=PingResponse)
def ping() -> PingResponse:
    """Confirm that the itinerary router is available."""
    return service.get_ping()


# Registered before "/{trip_id}" so "attractions" is never read as a trip ID.
@router.get("/attractions", response_model=AttractionPage)
def list_attractions(
    trip_id: int = Query(ge=1, description="The trip whose destination's catalog to list."),
    limit: int = Query(default=20, ge=1, le=100, description="Page size."),
    cursor: str | None = Query(
        default=None, min_length=1, description="next_cursor from the previous page."
    ),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> AttractionPage:
    """List the catalog attractions of the trip's destination, by name."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        return service.list_attraction_page(trip, limit, cursor)
    except service.InvalidCursorError as error:
        raise validation_error(["query", "cursor"], str(error))


@router.post("/generate", response_model=ItinerarySnapshot)
def generate(
    data: GenerateSnapshotRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> ItinerarySnapshot:
    """Plan the trip and save the result as a new version (locked items are kept)."""
    try:
        trip = get_trip_snapshot_for_user(session, data.trip_id, current_user.id)
    except UnsupportedDestinationError as error:
        raise validation_error(["body", "trip_id"], str(error))
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    try:
        return service.generate_itinerary(session, trip, data)
    except service.UnknownAttractionError as error:
        raise validation_error(["body", "attractions", error.index, "attraction_id"], str(error))
    except (service.VersionConflictError, service.LockedItemsConflictError) as error:
        raise conflict(str(error))


@router.post(
    "/{trip_id}/replan",
    response_model=ItinerarySnapshot,
    responses={
        409: {
            "description": "Version conflict, stale trip timestamp, or mismatched incompatible locked items"
        }
    },
)
def replan(
    trip_id: int = Path(ge=1, description="ID of the trip to replan."),
    *,
    data: ReplanSnapshotRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> ItinerarySnapshot:
    """Release explicitly confirmed incompatible locked visits and generate the next version."""
    try:
        trip = get_trip_snapshot_for_user(session, trip_id, current_user.id)
    except UnsupportedDestinationError as error:
        raise validation_error(["path", "trip_id"], str(error))
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    try:
        return service.replan_itinerary(session, trip, data)
    except service.ItineraryNotFoundError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    except service.UnknownAttractionError as error:
        raise validation_error(["body", "attractions", error.index, "attraction_id"], str(error))
    except (
        service.VersionConflictError,
        service.TripChangedError,
        service.LockedItemsConflictError,
    ) as error:
        raise conflict(str(error))


@router.get("/{trip_id}", response_model=ItinerarySnapshot)
def get_itinerary(
    trip_id: int,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> ItinerarySnapshot:
    """Return the current saved itinerary; 404 when none was generated yet."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        return service.get_itinerary(session, trip)
    except service.ItineraryNotFoundError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))


@router.get("/{trip_id}/versions", response_model=ItineraryVersionPage)
def list_versions(
    trip_id: int,
    limit: int = Query(default=20, ge=1, le=100, description="Page size."),
    cursor: str | None = Query(
        default=None, min_length=1, description="next_cursor from the previous page."
    ),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> ItineraryVersionPage:
    """List saved versions, newest first; empty before the first generation."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        return service.list_version_page(session, trip, limit, cursor)
    except service.InvalidCursorError as error:
        raise validation_error(["query", "cursor"], str(error))


@router.get("/{trip_id}/versions/{version}", response_model=ItinerarySnapshot)
def get_version(
    trip_id: int,
    version: int = Path(ge=1, description="Version number, 1 or higher."),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> ItinerarySnapshot:
    """Return one saved version exactly as it was saved."""
    trip = get_trip_or_404(session, trip_id, current_user)
    snapshot = service.get_itinerary_version(session, trip, version)
    if snapshot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=VERSION_NOT_FOUND)
    return snapshot


@router.patch("/{trip_id}/items/{item_id}", response_model=ItinerarySnapshot)
def update_item(
    trip_id: int,
    item_id: int,
    data: ItemSnapshotUpdate,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> ItinerarySnapshot:
    """Move, re-time or lock one item and save the result as a new version."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        return service.update_item(session, trip, item_id, data)
    except (service.ItineraryNotFoundError, service.ItemNotFoundError) as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    except (service.VersionConflictError, service.TripChangedError) as error:
        raise conflict(str(error))
    except service.InvalidItemChangeError as error:
        raise validation_error(["body", error.field_name], str(error))


@router.post("/{trip_id}/items", response_model=ItinerarySnapshot)
def add_item(
    trip_id: int,
    data: ItemSnapshotCreate,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> ItinerarySnapshot:
    """Add one catalog attraction as a locked visit and save a new version."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        return service.add_item(session, trip, data)
    except service.ItineraryNotFoundError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    except (
        service.VersionConflictError,
        service.TripChangedError,
        service.AttractionAlreadyPlannedError,
    ) as error:
        raise conflict(str(error))
    except service.InvalidItemChangeError as error:
        raise validation_error(["body", error.field_name], str(error))


@router.delete("/{trip_id}/items/{item_id}", response_model=ItinerarySnapshot)
def remove_item(
    trip_id: int,
    item_id: int,
    expected_version: int = Query(ge=1, description="The current version number."),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> ItinerarySnapshot:
    """Remove one visit and save the result as a new version."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        return service.remove_item(session, trip, item_id, expected_version)
    except (service.ItineraryNotFoundError, service.ItemNotFoundError) as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    except (service.VersionConflictError, service.TripChangedError) as error:
        raise conflict(str(error))


@router.put("/{trip_id}/schedule", response_model=ItinerarySnapshot)
def save_schedule(
    trip_id: int = Path(ge=1, description="ID of the trip whose schedule to save."),
    *,
    data: ScheduleSaveRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> ItinerarySnapshot:
    """Atomically save a reordered or batch-adjusted schedule as a single version."""
    try:
        trip = get_trip_snapshot_for_user(session, trip_id, current_user.id)
    except UnsupportedDestinationError as error:
        raise validation_error(["path", "trip_id"], str(error))
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    try:
        return service.save_schedule(session, trip, data)
    except service.ItineraryNotFoundError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    except (
        service.VersionConflictError,
        service.TripChangedError,
        service.AttractionAlreadyPlannedError,
    ) as error:
        raise conflict(str(error))
    except service.InvalidItemChangeError as error:
        raise validation_error(["body", error.field_name], str(error))


@router.get("/{trip_id}/custom-places", response_model=list[CustomPlaceRead])
def list_custom_places(
    trip_id: int = Path(ge=1, description="ID of the trip."),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> list[CustomPlaceRead]:
    """List traveller-defined custom places belonging to this trip."""
    trip = get_trip_or_404(session, trip_id, current_user)
    return service.list_custom_places(session, trip)


@router.post(
    "/{trip_id}/custom-places",
    response_model=CustomPlaceRead,
    status_code=status.HTTP_201_CREATED,
)
def create_custom_place(
    trip_id: int = Path(ge=1, description="ID of the trip."),
    *,
    data: CustomPlaceCreate,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> CustomPlaceRead:
    """Create a reusable traveller-defined custom place for this trip."""
    try:
        trip = get_trip_snapshot_for_user(session, trip_id, current_user.id)
    except UnsupportedDestinationError as error:
        raise validation_error(["path", "trip_id"], str(error))
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return service.create_custom_place(session, trip, data)


@router.post(
    "/{trip_id}/custom-places/geocode",
    response_model=CustomPlaceGeocodeResponse,
)
def geocode_custom_place(
    trip_id: int = Path(ge=1, description="ID of the trip."),
    *,
    data: CustomPlaceGeocodeRequest,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> CustomPlaceGeocodeResponse:
    """Match Malaysia coordinates for a custom place name via app.integrations."""
    try:
        trip = get_trip_snapshot_for_user(session, trip_id, current_user.id)
    except UnsupportedDestinationError as error:
        raise validation_error(["path", "trip_id"], str(error))
    if trip is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=TRIP_NOT_FOUND)
    return service.geocode_custom_place(session, trip, data)


@router.patch(
    "/{trip_id}/custom-places/{place_id}",
    response_model=CustomPlaceMutationResponse,
)
def update_custom_place(
    trip_id: int = Path(ge=1, description="ID of the trip."),
    place_id: int = Path(ge=1, description="ID of the custom place."),
    *,
    data: CustomPlaceUpdate,
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> CustomPlaceMutationResponse:
    """Update a custom place definition and sync active scheduled occurrences."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        return service.update_custom_place(session, trip, place_id, data)
    except service.CustomPlaceNotFoundError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    except service.VersionConflictError as error:
        raise conflict(str(error))


@router.delete(
    "/{trip_id}/custom-places/{place_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
def delete_custom_place(
    trip_id: int = Path(ge=1, description="ID of the trip."),
    place_id: int = Path(ge=1, description="ID of the custom place."),
    session: Session = Depends(get_session),
    current_user: UserRead = Depends(get_current_user),
) -> Response:
    """Delete a custom place from the trip's reusable custom place list."""
    trip = get_trip_or_404(session, trip_id, current_user)
    try:
        service.delete_custom_place(session, trip, place_id)
    except service.CustomPlaceNotFoundError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))
    return Response(status_code=status.HTTP_204_NO_CONTENT)
