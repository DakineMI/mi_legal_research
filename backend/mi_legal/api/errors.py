"""RFC 9457 problem+json errors. Clients key on ``code``, not on ``type``."""

from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .models import Problem

STORE_ERRORS = (sqlite3.Error, OSError)


class StoreUnavailable(Exception):
    """Raised by test doubles that simulate a down store."""


class ApiProblem(Exception):
    def __init__(
        self,
        status: int,
        code: str,
        title: str,
        detail: str | None = None,
    ) -> None:
        super().__init__(detail or title)
        self.status = status
        self.code = code
        self.title = title
        self.detail = detail

    def body(self) -> dict[str, Any]:
        problem = Problem(
            type="about:blank",
            title=self.title,
            status=self.status,
            code=self.code,  # type: ignore[arg-type]
            detail=self.detail,
        )
        return problem.model_dump(exclude_none=True)


def problem_response(problem: ApiProblem) -> JSONResponse:
    return JSONResponse(
        status_code=problem.status,
        content=problem.body(),
        media_type="application/problem+json",
    )


def validation_problem(detail: str) -> ApiProblem:
    return ApiProblem(400, "validation_error", "Bad request", detail)


def not_found_problem(detail: str) -> ApiProblem:
    return ApiProblem(404, "not_found", "Not found", detail)


def store_problem(detail: str = "The graph store is unavailable.") -> ApiProblem:
    return ApiProblem(503, "store_unavailable", "Store unavailable", detail)


def timeout_problem() -> ApiProblem:
    return ApiProblem(
        504,
        "answer_timeout",
        "Answer timed out",
        "The answerer exceeded the 25 second server deadline.",
    )


async def api_problem_handler(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ApiProblem)
    return problem_response(exc)


async def request_validation_handler(_request: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, RequestValidationError)
    return problem_response(validation_problem(str(exc.errors())))


async def unexpected_error_handler(_request: Request, exc: Exception) -> JSONResponse:
    return problem_response(
        ApiProblem(500, "internal_error", "Internal server error", str(exc))
    )
