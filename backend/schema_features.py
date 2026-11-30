"""Kiểm tra cột tùy chọn của DB để mã mới chạy được cả khi migration chưa được áp dụng."""

from sqlalchemy import text

from extensions import db


_present = set()


def has_column(table, column):
    """True nếu bảng có cột. Chỉ cache kết quả True, nên áp dụng migration xong là dùng ngay không cần restart."""
    key = (table, column)
    if key in _present:
        return True
    found = db.session.execute(
        text(
            """
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = current_schema() AND table_name = :table AND column_name = :column
            """
        ),
        {"table": table, "column": column},
    ).scalar_one_or_none()
    if found:
        _present.add(key)
    return bool(found)


def has_table(table):
    """True when an optional feature table exists in the active database."""
    if db.engine.dialect.name == "sqlite":
        found = db.session.execute(
            text("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = :table"),
            {"table": table},
        ).scalar_one_or_none()
    else:
        found = db.session.execute(
            text(
                """
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = current_schema() AND table_name = :table
                """
            ),
            {"table": table},
        ).scalar_one_or_none()
    return bool(found)
