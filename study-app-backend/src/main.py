import asyncio
import sys

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())


import socket as _socket

_orig_getaddrinfo = _socket.getaddrinfo

def _prefer_ipv4(host, port, family=0, type=0, proto=0, flags=0):
    results = _orig_getaddrinfo(host, port, family, type, proto, flags)
    ipv4 = [r for r in results if r[0] == _socket.AF_INET]
    ipv6 = [r for r in results if r[0] != _socket.AF_INET]
    return ipv4 + ipv6

_socket.getaddrinfo = _prefer_ipv4

from contextlib import asynccontextmanager, suppress
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from src.config import settings
from src.limiter import limiter
from src.routes import admin, attempts, auth, flashcards, folder_files, folders, health, job_descriptions, kojo, learning_modules, leetcode, leetcode_repair, leetcode_submissions, lectures, mcp, mcp_oauth, mock_interview, mock_ai_coding, mock_sysdesign, pad_calc, pattern_trails, practice_problems, saved_resume, slash_commands, speech, study_plans, surveys, system_design, tests, tower_defense, usage
from src.services import upload_recovery
from src.utils.safety_notice import SAFETY_HEADER, SafetyNoticeMiddleware
from src.utils.validators import MAX_UPLOAD_TOTAL_SIZE_BYTES

_MAX_REQUEST_BODY_BYTES = MAX_UPLOAD_TOTAL_SIZE_BYTES


class ContentSizeLimitMiddleware:
    """Reject requests whose Content-Length exceeds the upload cap before reading the body.

    Browsers always send Content-Length for multipart file uploads, so this
    prevents large PDFs from being buffered into memory and crashing the server.
    Returns 413 with a JSON detail field so the frontend error display works.

    Implemented as pure ASGI (not BaseHTTPMiddleware) on purpose: BaseHTTPMiddleware
    re-wraps every response in a StreamingResponse, which turns a client disconnect on a
    slow endpoint (e.g. the long LLM daily generation) into a noisy LocalProtocolError
    traceback. Pure ASGI passes the downstream send through untouched, so a disconnect is
    a quiet no-op instead.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            declared_size = 0
            for name, value in scope.get("headers", []):
                if name == b"content-length":
                    try:
                        declared_size = int(value)
                    except ValueError:
                        declared_size = 0
                    break
            if declared_size > _MAX_REQUEST_BODY_BYTES:
                limit_mb = _MAX_REQUEST_BODY_BYTES // (1024 * 1024)
                response = JSONResponse(
                    status_code=413,
                    content={"detail": f"Upload too large. Maximum total size is {limit_mb} MB."},
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # Upload parses run in this process and die with it. Fail their rows before
    # serving any request (so a new upload is never swept), then keep sweeping.
    await upload_recovery.recover_interrupted_uploads()
    sweeper = asyncio.create_task(upload_recovery.run_periodic_sweep())
    try:
        yield
    finally:
        sweeper.cancel()
        with suppress(asyncio.CancelledError):
            await sweeper


app = FastAPI(title="Study App", version="0.1.0", lifespan=lifespan)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

# ContentSizeLimitMiddleware is added first so that CORSMiddleware (added second)
# becomes the outermost wrapper. This ensures 413 responses include CORS headers
# and the frontend error handler can read the "detail" field.
app.add_middleware(SafetyNoticeMiddleware)
app.add_middleware(ContentSizeLimitMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # The app reads this to show the support / warning / suspended modal.
    expose_headers=[SAFETY_HEADER],
)

app.include_router(health.router)
app.include_router(speech.router)
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(folders.router)
app.include_router(folder_files.router)
app.include_router(practice_problems.router)
app.include_router(tests.router)
app.include_router(attempts.router)
app.include_router(flashcards.router)
app.include_router(kojo.router)
app.include_router(lectures.router)  # before leetcode: /leetcode/lectures must not hit a /leetcode/{x} route
app.include_router(leetcode_repair.router)
app.include_router(leetcode_submissions.router)
app.include_router(leetcode.router)
app.include_router(mock_interview.router)
app.include_router(mock_sysdesign.router)
app.include_router(mock_sysdesign.unit_router)
app.include_router(mock_ai_coding.router)
app.include_router(pattern_trails.router)
app.include_router(tower_defense.router)
app.include_router(job_descriptions.router)
app.include_router(saved_resume.router)
app.include_router(slash_commands.router)
app.include_router(surveys.router)
app.include_router(learning_modules.router)
app.include_router(study_plans.router)
app.include_router(study_plans.users_router)
app.include_router(system_design.router)
app.include_router(usage.router)
app.include_router(mcp_oauth.router)
app.include_router(mcp.router)
app.include_router(pad_calc.router)
