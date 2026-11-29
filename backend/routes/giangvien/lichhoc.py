"""Lịch học và bài kiểm tra của giảng viên.

GET    /auth/lecturer/schedule?start=&end=&types=CLASS   -> lịch trong khoảng (tối đa 62 ngày)
GET    /auth/lecturer/assessments                        -> các lịch kiểm tra/thi (QUIZ, EXAM)
POST   /auth/lecturer/assessments                        -> thêm lịch kiểm tra/thi cho một lớp
DELETE /auth/lecturer/assessments/<schedule_id>          -> hủy lịch kiểm tra/thi
"""

from datetime import datetime, timedelta, timezone
from uuid import UUID

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import bindparam, text
from sqlalchemy.exc import SQLAlchemyError

from auth_utils import LECTURER_REQUIRED_MESSAGE, LECTURER_ROLE, role_required
from extensions import db
from routes.giangvien.classroom.classroom import _materialize_existing_recurring_sessions
from schema_features import has_column
from user_lookup import current_lecturer_id


lecturer_schedule_bp = Blueprint(
    "lecturer_schedule", __name__, url_prefix="/auth/lecturer"
)

VIETNAM_TZ = timezone(timedelta(hours=7))
SCHEDULE_TYPES = ("CLASS", "QUIZ", "EXAM", "OTHER")
ASSESSMENT_TYPES = ("QUIZ", "EXAM")
MAX_RANGE = timedelta(days=62)
MAX_ASSESSMENTS = 200

def _select_schedule():
    location = "cs.location" if has_column("class_schedules", "location") else "NULL::text"
    return f"""
    SELECT cs.schedule_id::text AS id, cs.schedule_type AS type, cs.title, cs.description,
           cs.room_name, {location} AS location, cs.meeting_url, cs.start_time, cs.end_time,
           cs.status, c.class_id::text AS class_id, c.class_code, c.class_name,
           l.full_name AS instructor,
           s.session_id::text AS session_id, s.status AS session_status, s.delivery_mode
    FROM class_schedules cs
    JOIN classes c ON c.class_id = cs.class_id
    JOIN lecturers l ON l.lecturer_id = c.lecturer_id
    LEFT JOIN sessions s ON s.schedule_id = cs.schedule_id
    WHERE c.lecturer_id = CAST(:uid AS uuid) AND c.status = 'ACTIVE'
      AND cs.status <> 'CANCELLED'
"""


def _range_sql():
    return text(
        _select_schedule()
        + """
      AND cs.schedule_type IN :types
      AND cs.start_time >= :start AND cs.start_time < :end
    ORDER BY cs.start_time
    """
    ).bindparams(bindparam("types", expanding=True))


def _assessments_sql():
    return text(
        _select_schedule()
        + """
      AND cs.schedule_type IN ('QUIZ', 'EXAM')
    ORDER BY cs.start_time DESC
    LIMIT :limit
    """
    )


def _one_schedule_sql():
    return text(_select_schedule() + " AND cs.schedule_id = CAST(:schedule_id AS uuid)")


def _parse_datetime(value):
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=VIETNAM_TZ)


def _valid_uuid(value):
    try:
        return str(UUID(value))
    except (ValueError, TypeError, AttributeError):
        return None


def _serialize(row):
    return {
        "id": row["id"],
        "type": row["type"],
        "title": row["title"],
        "description": row["description"] or "",
        "roomName": row["room_name"] or "",
        "location": row["location"] or "",
        "meetingUrl": row["meeting_url"] or "",
        "startsAt": row["start_time"].isoformat(),
        "endsAt": row["end_time"].isoformat(),
        "status": row["status"],
        "classId": row["class_id"],
        "classCode": row["class_code"],
        "className": row["class_name"],
        "instructor": row["instructor"] or "",
        "sessionId": row["session_id"],
        "sessionStatus": row["session_status"],
        "deliveryMode": row["delivery_mode"],
    }


@lecturer_schedule_bp.route("/schedule", methods=["GET"])
@role_required(LECTURER_ROLE, message=LECTURER_REQUIRED_MESSAGE)
def list_schedule():
    start = _parse_datetime(request.args.get("start"))
    end = _parse_datetime(request.args.get("end"))
    if not start or not end or end <= start or end - start > MAX_RANGE:
        return jsonify({"message": "Khoảng thời gian không hợp lệ."}), 400

    requested = [t.strip().upper() for t in (request.args.get("types") or "CLASS").split(",")]
    types = [t for t in requested if t in SCHEDULE_TYPES]
    if not types:
        return jsonify({"message": "Loại lịch không hợp lệ."}), 400

    try:
        lecturer_id = current_lecturer_id()
        if not lecturer_id:
            return jsonify({"message": LECTURER_REQUIRED_MESSAGE}), 403
        if "CLASS" in types:
            _materialize_existing_recurring_sessions(lecturer_id)
            db.session.commit()
        rows = db.session.execute(
            _range_sql(), {"uid": lecturer_id, "types": types, "start": start, "end": end}
        ).mappings().all()
    except SQLAlchemyError:
        db.session.rollback()
        current_app.logger.exception("Failed to load lecturer schedule")
        return jsonify({"message": "Không thể tải lịch học."}), 500

    return jsonify({"items": [_serialize(row) for row in rows]})


@lecturer_schedule_bp.route("/assessments", methods=["GET"])
@role_required(LECTURER_ROLE, message=LECTURER_REQUIRED_MESSAGE)
def list_assessments():
    try:
        lecturer_id = current_lecturer_id()
        if not lecturer_id:
            return jsonify({"message": LECTURER_REQUIRED_MESSAGE}), 403
        rows = db.session.execute(
            _assessments_sql(), {"uid": lecturer_id, "limit": MAX_ASSESSMENTS}
        ).mappings().all()
    except SQLAlchemyError:
        db.session.rollback()
        current_app.logger.exception("Failed to load assessments")
        return jsonify({"message": "Không thể tải danh sách bài kiểm tra."}), 500

    return jsonify({"items": [_serialize(row) for row in rows]})


@lecturer_schedule_bp.route("/assessments", methods=["POST"])
@role_required(LECTURER_ROLE, message=LECTURER_REQUIRED_MESSAGE)
def create_assessment():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"message": "Dữ liệu bài kiểm tra không hợp lệ."}), 400

    class_id = _valid_uuid(body.get("classId"))
    kind = str(body.get("type", "")).upper()
    title = body.get("title")
    room = body.get("roomName") or ""
    description = body.get("description") or ""
    start = _parse_datetime(body.get("startAt"))
    end = _parse_datetime(body.get("endAt"))

    if not class_id:
        return jsonify({"message": "Vui lòng chọn lớp học."}), 400
    if kind not in ASSESSMENT_TYPES:
        return jsonify({"message": "Loại kiểm tra không hợp lệ."}), 400
    if not isinstance(title, str) or not title.strip() or len(title.strip()) > 200:
        return jsonify({"message": "Tên bài kiểm tra là bắt buộc và tối đa 200 ký tự."}), 400
    if not isinstance(room, str) or len(room.strip()) > 100:
        return jsonify({"message": "Phòng/địa điểm tối đa 100 ký tự."}), 400
    if not isinstance(description, str):
        return jsonify({"message": "Mô tả không hợp lệ."}), 400
    if not start or not end or end <= start:
        return jsonify({"message": "Giờ kết thúc phải sau giờ bắt đầu."}), 400

    try:
        lecturer_id = current_lecturer_id()
        if not lecturer_id:
            return jsonify({"message": LECTURER_REQUIRED_MESSAGE}), 403
        owned = db.session.execute(
            text(
                """
                SELECT 1 FROM classes
                WHERE class_id = CAST(:class_id AS uuid)
                  AND lecturer_id = CAST(:uid AS uuid) AND status = 'ACTIVE'
                """
            ),
            {"class_id": class_id, "uid": lecturer_id},
        ).scalar_one_or_none()
        if not owned:
            return jsonify({"message": "Không tìm thấy lớp học."}), 404

        schedule_id = db.session.execute(
            text(
                """
                INSERT INTO class_schedules (
                    class_id, schedule_type, title, description, start_time, end_time,
                    room_name, status, created_by_lecturer_id
                )
                VALUES (
                    CAST(:class_id AS uuid), :kind, :title, NULLIF(:description, ''),
                    :start, :end, NULLIF(:room, ''), 'SCHEDULED', CAST(:uid AS uuid)
                )
                RETURNING schedule_id::text
                """
            ),
            {
                "class_id": class_id,
                "kind": kind,
                "title": title.strip(),
                "description": description.strip(),
                "start": start,
                "end": end,
                "room": room.strip(),
                "uid": lecturer_id,
            },
        ).scalar_one()
        db.session.commit()
        row = db.session.execute(
            _one_schedule_sql(), {"uid": lecturer_id, "schedule_id": schedule_id}
        ).mappings().one()
    except SQLAlchemyError:
        db.session.rollback()
        current_app.logger.exception("Failed to create assessment")
        return jsonify({"message": "Không thể lưu lịch kiểm tra. Vui lòng thử lại."}), 500

    return jsonify({"item": _serialize(row), "message": "Đã thêm lịch kiểm tra."}), 201


@lecturer_schedule_bp.route("/assessments/<schedule_id>", methods=["DELETE"])
@role_required(LECTURER_ROLE, message=LECTURER_REQUIRED_MESSAGE)
def cancel_assessment(schedule_id):
    normalized = _valid_uuid(schedule_id)
    if not normalized:
        return jsonify({"message": "Không tìm thấy lịch kiểm tra."}), 404

    try:
        lecturer_id = current_lecturer_id()
        if not lecturer_id:
            return jsonify({"message": LECTURER_REQUIRED_MESSAGE}), 403
        result = db.session.execute(
            text(
                """
                UPDATE class_schedules cs
                SET status = 'CANCELLED', updated_at = NOW()
                FROM classes c
                WHERE cs.schedule_id = CAST(:schedule_id AS uuid)
                  AND c.class_id = cs.class_id
                  AND c.lecturer_id = CAST(:uid AS uuid)
                  AND cs.schedule_type IN ('QUIZ', 'EXAM')
                  AND cs.status <> 'CANCELLED'
                """
            ),
            {"schedule_id": normalized, "uid": lecturer_id},
        )
        db.session.commit()
    except SQLAlchemyError:
        db.session.rollback()
        current_app.logger.exception("Failed to cancel assessment")
        return jsonify({"message": "Không thể hủy lịch kiểm tra."}), 500

    if result.rowcount == 0:
        return jsonify({"message": "Không tìm thấy lịch kiểm tra."}), 404
    return jsonify({"message": "Đã hủy lịch kiểm tra."})
