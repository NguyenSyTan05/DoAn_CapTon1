"""Tra cứu tài khoản đang đăng nhập (JWT identity = email) cho các route dùng chung nhiều vai trò."""

from flask_jwt_extended import get_jwt_identity
from sqlalchemy import text

from extensions import db


def _active_account_id(table, id_column):
    email = get_jwt_identity()
    if not isinstance(email, str):
        return None
    return db.session.execute(
        text(
            f"""
            SELECT {id_column}::text
            FROM {table}
            WHERE lower(email) = lower(:email) AND is_active = TRUE
            """
        ),
        {"email": email},
    ).scalar_one_or_none()


def current_lecturer_id():
    return _active_account_id("lecturers", "lecturer_id")


def current_student_id():
    return _active_account_id("students", "student_id")


def lecturer_session_href(session_id, status):
    if status == "LIVE":
        return f"/dashboard/teacher?session={session_id}"
    state = "ended" if status in ("ENDED", "CANCELLED") else "upcoming"
    return f"/giangvien/classroom/{session_id}?status={state}"


def student_session_href(session_id, status):
    return f"/room?session={session_id}" if status == "LIVE" else f"/sinhvien/classroom/{session_id}"
