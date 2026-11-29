# ClassBridge AI Service (FastAPI, cổng 8000)

Dịch vụ AI thời gian thực cho nền tảng lớp học song ngữ EMI ClassBridge:
- **Live Translate (`WS /api/v1/ws/live-translate`)**: Nhận dạng giọng nói Faster-Whisper (CTranslate2) + dịch EN ↔ VI (NLLB-200 qua HuggingFace Transformers) + broadcast theo từng phiên học.
- **Q&A & Semantic Clustering**: Lưu câu hỏi ẩn danh, gom cụm ngữ nghĩa bằng MiniLM-L12-v2 + `ThresholdGraphClustering` (`connected_components`), trả lời song ngữ & đẩy WebSocket real-time (`/api/v1/ws/qa`).
- **RAG Chatbot Học liệu (`/api/v1/chatbot/*`)**: Trích xuất Slide PDF + phụ đề, đồng bộ & tìm kiếm qua Qdrant Vector DB kèm bộ nhớ đệm LRU, 6 lớp bảo vệ (Prompt Injection, PII Masker, Governor, DynamicBatcher).
- **Tóm tắt bài giảng & Heatmap (`/api/v1/summaries*`)**: Hybrid Semantic Extractive + adapter LLM ngoài tuỳ chọn (Ollama / OpenAI-compatible).
- **Slide Sync & Engagement (`/api/v1/slides/*`, `WS /api/v1/ws/slides`)**: Chia sẻ PDF và đồng bộ trang slide theo thời gian thực.

## Khởi chạy & Kiểm thử

```bash
cd ai-service
pip install -r requirements.txt
cp .env.example .env
python -m uvicorn main:app --host 0.0.0.0 --port 8000
```

Chạy kiểm thử đơn vị và kiểm tra drift:
```bash
cd ai-service && pytest tests/ -v
python ai-service/scripts/drift_meter.py
```

## Cấu hình môi trường (`ai-service/.env`)

`main.py` **tự động nạp** `ai-service/.env` khi khởi động (qua `python-dotenv`).

| Biến môi trường | Mặc định | Ý nghĩa |
|---|---|---|
| `AI_AUTH_MODE` | `enforce` | `enforce`: bắt buộc JWT Flask + kiểm tra quyền vào phòng cho cả REST & WebSocket; `off`: chỉ dùng dev/test cục bộ |
| `SECRET_KEY` | *(bắt buộc)* | Phải khớp hoàn toàn với `SECRET_KEY` của Flask (`>= 32` ký tự) |
| `FLASK_API_URL` | `http://127.0.0.1:5000` | Địa chỉ Flask backend để xác minh quyền phòng và proxy gateway |
| `AI_STORAGE_BACKEND` | `memory` | `memory` (RAM + JSON cục bộ) hoặc `postgres` (đồng bộ thêm PostgreSQL qua `DATABASE_URL`) |
| `QDRANT_URL` | `http://127.0.0.1:6333` | Vector DB cho RAG Chatbot (tự fallback sang RAM nếu Qdrant tắt) |
| `RAG_SIMILARITY_THRESHOLD` | `0.32` | Ngưỡng độ tin cậy tối thiểu cho câu trả lời RAG |
| `AI_ALLOW_LAN_ORIGINS` | `1` | Cho phép thiết bị trong mạng LAN nội bộ gọi API |
| `AI_ALLOW_CLOUD_PREVIEW_ORIGINS` | `0` | Đặt `1` chỉ khi cần cho phép preview domain `*.vercel.app` / `*.trycloudflare.com` |

## Danh sách API chính (`/api/v1/...`)

| Endpoint | Quyền | Mô tả |
|---|---|---|
| `GET /healthz`, `GET /` | Công khai | Liveness probe |
| `GET /api/v1/metrics` | Đăng nhập (JWT) | Thông số độ trễ, DynamicBatcher, Governor |
| `POST /api/v1/questions`, `GET /api/v1/questions` | Thành viên phiên | Gửi / xem câu hỏi ẩn danh |
| `POST /api/v1/questions/aggregate` | Đăng nhập (JWT) | Gom cụm câu hỏi ngữ nghĩa EN/VI |
| `GET/POST/DELETE /api/v1/answers` | Thành viên / Giảng viên | Xem / trả lời / xóa câu trả lời Q&A |
| `POST /api/v1/translate` | Đăng nhập (JWT) | Dịch văn bản EN ↔ VI |
| `POST /api/v1/slides/file`, `GET /api/v1/slides/file\|state\|engagement`, `POST /api/v1/slides/event` | Giảng viên / Thành viên | Quản lý PDF slide và biểu đồ tương tác theo trang |
| `GET /api/v1/summaries`, `POST /api/v1/summaries/generate`, `PATCH /api/v1/summaries` | Thành viên / Giảng viên | Tóm tắt bài giảng, phiên bản & ghi chú cá nhân |
| `POST /api/v1/chatbot/ask`, `POST /api/v1/chatbot/escalate`, `GET /api/v1/chatbot/history` | Thành viên phiên | RAG Chatbot hỏi đáp học liệu & chuyển tiếp cho giảng viên |
| `WS /api/v1/ws/live-translate`, `WS /api/v1/ws/qa`, `WS /api/v1/ws/slides` | JWT + quyền phiên (`verify_ws_access`) | Kênh WebSocket thời gian thực |
