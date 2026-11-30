"""
lifespan.py (core)
====================
Vòng đời ứng dụng: nạp toàn bộ mô hình AI 1 lần khi khởi động, khởi chạy
`DynamicBatcher`, `RAGChatbotService`, `FlaskSync` (đồng bộ bền Q&A & phụ đề qua
Flask `/internal/...`), và gắn toàn bộ các kho dữ liệu theo phiên vào `app.state`.
"""

from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI

from core import auth
from core.ai import ai_service
from core.batcher import DynamicBatcher
from core.flask_sync import FlaskSync
from core.session_scope import SessionScoped
from modules.live_translate.rooms import RoomRegistry
from modules.live_translate.speech_engine import WhisperEngine
from modules.qa.answer_store import AnswerStore, InMemoryAnswerStore
from modules.qa.qa_broadcast import QAConnectionManager
from modules.qa.question_store import InMemoryQuestionStore, QuestionStore
from modules.question_clustering.semantic_question_aggregator import (
    CustomSemanticQuestionAggregator,
)
from modules.rag_chatbot.service import RAGChatbotService, verify_qdrant_collection_on_startup
from modules.slides.deck_store import MAX_DECKS, SlideDeck
from modules.slides.slide_store import InMemorySlideEventStore, SlideEventStore

logger = logging.getLogger("classbridge.lifespan")


@asynccontextmanager
async def lifespan(app: FastAPI):
    auth.settings = auth.load_settings()
    auth.validate_settings()
    logger.info("Đang tải toàn bộ mô hình AI lên bộ nhớ...")
    batcher: DynamicBatcher | None = None
    try:
        # 1. Nạp NLLB-200 và Faster-Whisper (SpeechEngine)
        try:
            await asyncio.to_thread(ai_service.load_models, False)
            logger.info("✅ NLLB-200 (%s) đã sẵn sàng", ai_service.device)
        except Exception as exc:  # noqa: BLE001
            logger.warning("⚠️ Không nạp được NLLB-200 (tạm chạy chế độ chỉ STT): %s", exc)

        engine = WhisperEngine()
        await asyncio.to_thread(engine.load)
        app.state.speech_engine = engine
        app.state.live_rooms = RoomRegistry()
        logger.info("✅ STT %s (%s/%s) đã sẵn sàng", engine.name, engine.device, engine.compute_type)

        # 2. Nạp Multilingual MiniLM + DynamicBatcher
        aggregator = await asyncio.to_thread(
            CustomSemanticQuestionAggregator, device="cpu", translator=ai_service
        )
        app.state.aggregator = aggregator
        max_queue = max(8, int(os.getenv("AI_BATCHER_MAX_QUEUE", "128")))
        batcher = DynamicBatcher(aggregator.encode_questions, max_queue_size=max_queue)
        await batcher.start()
        app.state.embedding_batcher = batcher
        app.state.proxy_client = httpx.AsyncClient(timeout=30.0)
        logger.info(
            "✅ Semantic Question Aggregator & DynamicBatcher đã sẵn sàng (Chiến lược: %s)",
            aggregator.clustering_strategy_name,
        )

        # 3. Khởi tạo RAG Chatbot Service
        await asyncio.to_thread(verify_qdrant_collection_on_startup)
        app.state.rag_service = RAGChatbotService()
        logger.info("✅ RAG Chatbot Service đã sẵn sàng")

        # 4. Kho Q&A, Broadcast & Slide theo phiên
        app.state.answer_stores = SessionScoped[AnswerStore](InMemoryAnswerStore)
        app.state.qa_manager = QAConnectionManager()
        app.state.question_stores = SessionScoped[QuestionStore](InMemoryQuestionStore)
        app.state.slide_stores = SessionScoped[SlideEventStore](InMemorySlideEventStore)
        app.state.slide_decks = SessionScoped[SlideDeck](SlideDeck, max_sessions=MAX_DECKS)
        app.state.slide_manager = QAConnectionManager()
        logger.info("✅ Toàn bộ Session Stores đã sẵn sàng")

        # 5. Lưu bền qua Flask (/internal/...)
        app.state.flask_sync = FlaskSync.from_env()
        await app.state.flask_sync.start()
        logger.info("Lưu bền qua Flask: %s", "bật" if app.state.flask_sync.enabled else "tắt")
    except Exception as exc:
        logger.critical("LỖI KHỞI ĐỘNG: Không thể tải mô hình: %s", exc)
        raise exc

    yield

    logger.info("Đang tắt dịch vụ ClassBridge...")
    if getattr(app.state, "flask_sync", None) is not None:
        await app.state.flask_sync.stop()
        app.state.flask_sync = None
    if batcher is not None:
        await batcher.stop()
    proxy_client = getattr(app.state, "proxy_client", None)
    if proxy_client is not None:
        await proxy_client.aclose()
        app.state.proxy_client = None
    app.state.embedding_batcher = None
    app.state.rag_service = None
    app.state.aggregator = None
    app.state.speech_engine = None
    app.state.live_rooms = None
    app.state.answer_stores = None
    app.state.qa_manager = None
    app.state.question_stores = None
    app.state.slide_stores = None
    app.state.slide_decks = None
    app.state.slide_manager = None
