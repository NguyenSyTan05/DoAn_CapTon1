"""
main.py
=======
ClassBridge Unified AI & Cloud Gateway — điểm vào FastAPI:
- Cấu hình CORS linh hoạt (hỗ trợ localhost, mạng LAN và Vercel/Cloudflare Preview).
- Gộp đầy đủ các router nghiệp vụ AI (Live Translate, Q&A, Reply Events, Room Audio/Media,
  Question Clustering, Slides, Translate, RAG Chatbot).
- Cổng proxy thống nhất chuyển tiếp các route REST của Flask (`/auth/*`, `/giang-vien/*`,
  `/learning/*`, `/search/*`, `/notifications/*`, `/chatbot/*`, `/health`, `/ready`) về
  `FLASK_API_URL` (`127.0.0.1:5000`) để chỉ cần mở duy nhất 1 Cloudflare Tunnel trên cổng `8000`.
"""

from __future__ import annotations

import logging
import os
import time
from pathlib import Path

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent / ".env")
except Exception:
    pass

import httpx
from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from core.auth import require_user
from core.governor import governor
from core.lifespan import lifespan
from modules.live_translate.router import router as live_translate_router
from modules.qa.reply_events import router as reply_events_router
from modules.qa.room_audio import router as room_audio_router
from modules.qa.router import router as qa_router
from modules.question_clustering.router import router as question_clustering_router
from modules.rag_chatbot.router import router as rag_chatbot_router
from modules.room_media import router as room_media_router
from modules.slides.router import router as slides_router
from modules.translate.router import router as translate_router

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

app = FastAPI(
    title="ClassBridge API",
    description="Hệ thống Hỗ trợ Tương tác Lớp học Song ngữ EMI thời gian thực",
    version="2.1.0",
    lifespan=lifespan,
)

DEFAULT_ALLOWED_ORIGINS = "http://localhost:4000,http://127.0.0.1:4000"
allowed_origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv("AI_ALLOWED_ORIGINS", DEFAULT_ALLOWED_ORIGINS).split(",")
    if origin.strip()
]
_allow_lan = os.getenv("AI_ALLOW_LAN_ORIGINS", "1").strip().lower() in ("1", "true", "yes")
_allow_cloud_preview = (
    os.getenv("AI_ALLOW_CLOUD_PREVIEW_ORIGINS", "1").strip().lower() in ("1", "true", "yes")
)
_lan_patterns: list[str] = []
if _allow_lan:
    _lan_patterns.append(
        r"localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|"
        r"192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}"
    )
if _allow_cloud_preview:
    _lan_patterns.append(r"[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)*\.(vercel\.app|trycloudflare\.com)")
allow_lan_regex = (
    rf"^https?://({'|'.join(_lan_patterns)})(:\d+)?$" if _lan_patterns else None
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=allow_lan_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def track_request_latency(request: Request, call_next):
    t0 = time.perf_counter()
    try:
        return await call_next(request)
    finally:
        governor.record_latency((time.perf_counter() - t0) * 1000.0)


app.include_router(live_translate_router)
app.include_router(question_clustering_router)
app.include_router(qa_router)
app.include_router(reply_events_router)
app.include_router(room_audio_router)
app.include_router(slides_router)
app.include_router(translate_router)
app.include_router(room_media_router)
app.include_router(rag_chatbot_router)


@app.get("/")
async def gateway_root():
    return {"service": "ClassBridge Unified Gateway", "status": "ok"}


@app.get("/healthz")
async def health():
    return {"status": "ok"}


@app.get("/api/v1/metrics", dependencies=[Depends(require_user)])
async def runtime_metrics(request: Request):
    batcher = getattr(request.app.state, "embedding_batcher", None)
    q_depth = batcher.queue_depth if batcher is not None else 0
    fill = batcher.batch_fill_ratio if batcher is not None else 0.0
    return governor.snapshot(queue_depth=q_depth, batch_fill_ratio=fill)


# ---------------------------------------------------------------------------
# Unified Cloud Gateway Proxy -> Flask Backend (:5000)
# (Tuyệt đối KHÔNG proxy /internal/* ra ngoài công cộng)
# ---------------------------------------------------------------------------
_HOP_BY_HOP_HEADERS = frozenset(
    {
        "connection",
        "keep-alive",
        "proxy-authenticate",
        "proxy-authorization",
        "te",
        "trailers",
        "transfer-encoding",
        "upgrade",
        "content-encoding",
        "content-length",
        "host",
    }
)


async def _forward_to_flask(target_path: str, request: Request) -> Response:
    flask_base = os.getenv("FLASK_API_URL", "http://127.0.0.1:5000").rstrip("/")
    query = f"?{request.url.query}" if request.url.query else ""
    target_url = f"{flask_base}/{target_path.lstrip('/')}{query}"

    fwd_headers = {
        k: v
        for k, v in request.headers.items()
        if k.lower() not in _HOP_BY_HOP_HEADERS and not k.lower().startswith("origin")
    }
    client_host = (
        request.headers.get("cf-connecting-ip")
        or (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
        or (request.client.host if request.client else "")
    )
    if client_host:
        fwd_headers["X-Forwarded-For"] = client_host
        fwd_headers["X-Real-IP"] = client_host
    body = await request.body()

    client: httpx.AsyncClient | None = getattr(request.app.state, "proxy_client", None)
    try:
        if client is not None:
            upstream = await client.request(
                method=request.method,
                url=target_url,
                headers=fwd_headers,
                content=body,
            )
        else:
            async with httpx.AsyncClient(timeout=30.0) as tmp_client:
                upstream = await tmp_client.request(
                    method=request.method,
                    url=target_url,
                    headers=fwd_headers,
                    content=body,
                )
    except httpx.TimeoutException:
        return JSONResponse(
            status_code=504,
            content={"message": "Backend Flask không phản hồi kịp thời (Gateway Timeout)."},
        )
    except httpx.RequestError:
        return JSONResponse(
            status_code=502,
            content={"message": "Không thể kết nối tới Backend Flask (Bad Gateway)."},
        )

    resp_headers = {
        k: v
        for k, v in upstream.headers.items()
        if k.lower() not in _HOP_BY_HOP_HEADERS
        and not k.lower().startswith("access-control-")
        and k.lower() != "vary"
    }
    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        headers=resp_headers,
        media_type=upstream.headers.get("content-type"),
    )


_PROXY_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]


@app.api_route("/auth", methods=_PROXY_METHODS, include_in_schema=False)
@app.api_route("/auth/{subpath:path}", methods=_PROXY_METHODS, include_in_schema=False)
async def proxy_auth(request: Request, subpath: str = "") -> Response:
    return await _forward_to_flask(f"auth/{subpath}" if subpath else "auth", request)


@app.api_route("/giang-vien", methods=_PROXY_METHODS, include_in_schema=False)
@app.api_route("/giang-vien/{subpath:path}", methods=_PROXY_METHODS, include_in_schema=False)
async def proxy_lecturer(request: Request, subpath: str = "") -> Response:
    return await _forward_to_flask(f"giang-vien/{subpath}" if subpath else "giang-vien", request)


@app.api_route("/learning", methods=_PROXY_METHODS, include_in_schema=False)
@app.api_route("/learning/{subpath:path}", methods=_PROXY_METHODS, include_in_schema=False)
async def proxy_learning(request: Request, subpath: str = "") -> Response:
    return await _forward_to_flask(f"learning/{subpath}" if subpath else "learning", request)


@app.api_route("/search", methods=_PROXY_METHODS, include_in_schema=False)
@app.api_route("/search/{subpath:path}", methods=_PROXY_METHODS, include_in_schema=False)
async def proxy_search(request: Request, subpath: str = "") -> Response:
    return await _forward_to_flask(f"search/{subpath}" if subpath else "search", request)


@app.api_route("/notifications", methods=_PROXY_METHODS, include_in_schema=False)
@app.api_route("/notifications/{subpath:path}", methods=_PROXY_METHODS, include_in_schema=False)
async def proxy_notifications(request: Request, subpath: str = "") -> Response:
    return await _forward_to_flask(f"notifications/{subpath}" if subpath else "notifications", request)


@app.api_route("/chatbot", methods=_PROXY_METHODS, include_in_schema=False)
@app.api_route("/chatbot/{subpath:path}", methods=_PROXY_METHODS, include_in_schema=False)
async def proxy_chatbot(request: Request, subpath: str = "") -> Response:
    return await _forward_to_flask(f"chatbot/{subpath}" if subpath else "chatbot", request)


@app.api_route("/health", methods=["GET"], include_in_schema=False)
async def proxy_flask_health(request: Request) -> Response:
    return await _forward_to_flask("health", request)


@app.api_route("/ready", methods=["GET"], include_in_schema=False)
async def proxy_flask_ready(request: Request) -> Response:
    return await _forward_to_flask("ready", request)
