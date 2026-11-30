"""Re-export bản AiService tối ưu (bật KV-cache use_cache=True, CUDA warmup, float16)."""

from modules.live_translate.tools.ai_service import AiService

__all__ = ["AiService"]
