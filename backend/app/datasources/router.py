"""HTTP endpoints for the Data Sources page: /api/datasources.

Every endpoint needs Depends(require_admin): only the integration lead may
see or change data sources. API keys are write-only and never returned.
"""

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from sqlmodel import Session

from app.core.auth import require_admin
from app.core.db import get_session
from app.datasources import service
from app.datasources.schemas import ConnectionTestResult, DataSourceRead, DataSourceUpdate
from app.integrations import registry
from app.users.schemas import UserRead

PREFIX = "/api/datasources"

router = APIRouter(prefix=PREFIX, tags=["datasources"])


def unknown_service_404(error: service.UnknownServiceError) -> HTTPException:
    """Turn an unknown service name into a 404 response."""
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error))


def validation_422(field: str, message: str) -> HTTPException:
    """A 422 in the same shape as FastAPI's own validation errors."""
    return HTTPException(
        status_code=422,
        detail=[{"type": "value_error", "loc": ["body", field], "msg": message}],
    )


@router.get("", response_model=list[DataSourceRead])
def list_data_sources(
    session: Session = Depends(get_session),
    admin: UserRead = Depends(require_admin),
) -> list[DataSourceRead]:
    """List every service with its providers, current choice and last test."""
    return service.list_data_sources(session)


@router.patch("/{service_name}", response_model=DataSourceRead)
def update_data_source(
    service_name: str,
    data: DataSourceUpdate,
    session: Session = Depends(get_session),
    admin: UserRead = Depends(require_admin),
) -> DataSourceRead:
    """Choose a provider, save an API key, or remove the saved key.

    The change applies to the next request at once; the service's cache is cleared.
    """
    try:
        return service.update_data_source(session, service_name, data, admin.id)
    except service.UnknownServiceError as error:
        raise unknown_service_404(error)
    except service.DataSourceValidationError as error:
        raise validation_422(error.field, error.message)
    except service.EncryptionKeyError as error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(error))


@router.post("/{service_name}/test", response_model=ConnectionTestResult)
def test_data_source(
    service_name: str,
    session: Session = Depends(get_session),
    admin: UserRead = Depends(require_admin),
) -> ConnectionTestResult:
    """Send one small real request through the current provider and store the result.

    A failing provider gives ok=false with a readable message, never a 500.
    """
    try:
        current = service.resolve_setting(session, service_name)
    except service.UnknownServiceError as error:
        raise unknown_service_404(error)

    check = registry.run_connection_test(service_name, current.provider, current.api_key)
    return service.save_test_result(
        session,
        service_name,
        provider=current.provider,
        ok=check.ok,
        message=check.message,
        latency_ms=check.latency_ms,
        sample_summary=check.sample_summary,
    )


async def validation_error_handler(request: Request, error: RequestValidationError) -> Response:
    """Send 422 errors as usual, but never echo request values for data sources.

    FastAPI normally copies the rejected value into the error ("input"). For
    /api/datasources that value could be an API key, so it is removed there.
    Other paths keep FastAPI's normal behaviour. Registered in app/main.py.
    """
    if not request.url.path.startswith(PREFIX):
        return await request_validation_exception_handler(request, error)
    errors = [
        {key: value for key, value in item.items() if key not in ("input", "ctx")}
        for item in error.errors()
    ]
    return JSONResponse(
        status_code=422,
        content={"detail": jsonable_encoder(errors)},
    )
