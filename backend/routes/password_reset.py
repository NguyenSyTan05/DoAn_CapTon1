import re
import secrets
import smtplib
import time

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import text
from werkzeug.security import check_password_hash, generate_password_hash

from email_utils import is_valid_email_format
from extensions import db
from request_limits import request_limit_exceeded
from verification_service import send_password_reset_email


password_reset_bp = Blueprint(
    "password_reset", __name__, url_prefix="/auth/password"
)

password_reset_challenges = {}
password_reset_send_times = {}
challenge_ttl_seconds = 600
send_cooldown_seconds = 60
max_verification_attempts = 5

ACCOUNT_TABLES = (
    ("students", "student"),
    ("lecturers", "lecturer"),
    ("admins", "admin"),
)
TABLES_BY_ROLE = {role: table for table, role in ACCOUNT_TABLES}
COMMON_PASSWORDS = {
    "password", "password1", "password123", "password123!", "qwerty123",
    "admin123", "welcome1", "letmein123", "iloveyou1", "abc12345",
    "12345678", "123456789", "qwerty123!", "student123!",
}


def _new_code_and_choices():
    code = secrets.randbelow(201) - 100
    choices = [code]
    while len(choices) < 4:
        choice = secrets.randbelow(201) - 100
        if choice not in choices:
            choices.append(choice)
    secrets.SystemRandom().shuffle(choices)
    return code, choices


def _active_account_role(email):
    for table, role in ACCOUNT_TABLES:
        account = db.session.execute(
            text(
                f"SELECT is_active FROM {table} "
                "WHERE lower(email) = :email"
            ),
            {"email": email},
        ).mappings().first()
        if account:
            return role if account["is_active"] is True else None
    return None


@password_reset_bp.route("/forgot", methods=["POST"])
def request_password_reset():
    if request_limit_exceeded(("password-reset-request", request.remote_addr), 5, 900):
        return jsonify({"message": "Too many reset requests. Please try again later."}), 429

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"message": "Enter a valid email address."}), 400
    email_value = payload.get("email", "")
    if not is_valid_email_format(email_value):
        return jsonify({"message": "Enter a valid email address."}), 400
    email = email_value.lower()

    now = time.monotonic()
    last_sent = password_reset_send_times.get(email)
    if last_sent is not None and now - last_sent < send_cooldown_seconds:
        return jsonify({
            "message": "Please wait before requesting another reset email.",
            "retryAfter": int(send_cooldown_seconds - (now - last_sent)),
        }), 429

    try:
        role = _active_account_role(email)
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Password reset account lookup failed")
        return jsonify({"message": "Password reset is temporarily unavailable."}), 503

    code, choices = _new_code_and_choices()
    challenge_id = secrets.token_urlsafe(32)
    for previous_id, previous in list(password_reset_challenges.items()):
        if previous["email"] == email:
            del password_reset_challenges[previous_id]

    password_reset_challenges[challenge_id] = {
        "email": email,
        "code": code,
        "choices": choices,
        "expires_at": now + challenge_ttl_seconds,
        "verified": False,
        "attempts": 0,
        "role": role,
    }
    password_reset_send_times[email] = now

    if role:
        try:
            send_password_reset_email(email, code)
        except (OSError, smtplib.SMTPException, RuntimeError):
            current_app.logger.exception("Failed to send password reset email")

    return jsonify({
        "challengeId": challenge_id,
        "choices": choices,
        "expiresIn": challenge_ttl_seconds,
        "message": "If an account exists for this email, a reset number has been sent.",
    }), 202


@password_reset_bp.route("/verify", methods=["POST"])
def verify_password_reset_number():
    if request_limit_exceeded(("password-reset-verify", request.remote_addr), 20, 900):
        return jsonify({"message": "Too many verification attempts. Please try again later."}), 429

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"message": "Invalid verification request."}), 400
    challenge_id = payload.get("challengeId")
    selected_number = payload.get("selectedNumber")
    if not isinstance(challenge_id, str):
        return jsonify({"message": "Reset request expired. Request a new email code."}), 400

    challenge = password_reset_challenges.get(challenge_id)
    if not challenge or time.monotonic() >= challenge["expires_at"]:
        password_reset_challenges.pop(challenge_id, None)
        return jsonify({"message": "Reset request expired. Request a new email code."}), 400
    if challenge["attempts"] >= max_verification_attempts:
        password_reset_challenges.pop(challenge_id, None)
        return jsonify({"message": "Too many verification attempts. Request a new email code."}), 429
    if type(selected_number) is not int or selected_number not in challenge["choices"]:
        return jsonify({"message": "Select one of the displayed numbers."}), 400
    if selected_number != challenge["code"]:
        challenge["attempts"] += 1
        return jsonify({
            "verified": False,
            "message": "That number did not match. Please try again.",
        }), 200
    if not challenge["role"]:
        return jsonify({"message": "Reset request is invalid or expired."}), 400

    challenge["verified"] = True
    return jsonify({"verified": True}), 200


@password_reset_bp.route("/reset", methods=["POST"])
def reset_password():
    if request_limit_exceeded(("password-reset-complete", request.remote_addr), 10, 900):
        return jsonify({"message": "Too many reset attempts. Please try again later."}), 429

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"message": "Invalid password reset request."}), 400
    challenge_id = payload.get("challengeId")
    password = payload.get("password")
    confirm_password = payload.get("confirmPassword")
    if not isinstance(challenge_id, str):
        return jsonify({"message": "Verify your email before resetting the password."}), 400

    challenge = password_reset_challenges.get(challenge_id)
    if (
        not challenge
        or not challenge["verified"]
        or time.monotonic() >= challenge["expires_at"]
        or challenge["role"] not in TABLES_BY_ROLE
    ):
        password_reset_challenges.pop(challenge_id, None)
        return jsonify({"message": "Verify your email before resetting the password."}), 400

    if not isinstance(password, str) or not 8 <= len(password) <= 64:
        return jsonify({"message": "Password must contain 8 to 64 characters."}), 400
    for pattern, message in (
        (r"[A-Z]", "Password must contain an uppercase letter."),
        (r"[a-z]", "Password must contain a lowercase letter."),
        (r"[0-9]", "Password must contain a digit."),
        (r"[^A-Za-z0-9\s]", "Password must contain a special character."),
    ):
        if not re.search(pattern, password):
            return jsonify({"message": message}), 400
    if password.casefold() in COMMON_PASSWORDS:
        return jsonify({"message": "Choose a less common password."}), 400
    if password != confirm_password:
        return jsonify({"message": "Passwords do not match."}), 400

    table = TABLES_BY_ROLE[challenge["role"]]
    try:
        account = db.session.execute(
            text(
                f"SELECT password_hash FROM {table} "
                "WHERE lower(email) = :email AND is_active = TRUE"
            ),
            {"email": challenge["email"]},
        ).mappings().first()
        if not account:
            db.session.rollback()
            return jsonify({"message": "Reset request is invalid or expired."}), 400
        try:
            password_matches = check_password_hash(account["password_hash"], password)
        except (TypeError, ValueError):
            current_app.logger.warning("Stored password hash is invalid during reset")
            password_matches = False
        if password_matches:
            db.session.rollback()
            return jsonify({
                "code": "password_unchanged",
                "message": "New password must be different from your current password.",
            }), 400

        result = db.session.execute(
            text(
                f"UPDATE {table} SET password_hash = :password_hash "
                "WHERE lower(email) = :email AND is_active = TRUE"
            ),
            {
                "password_hash": generate_password_hash(password),
                "email": challenge["email"],
            },
        )
        if result.rowcount != 1:
            db.session.rollback()
            return jsonify({"message": "Reset request is invalid or expired."}), 400
        db.session.commit()
    except Exception:
        db.session.rollback()
        current_app.logger.exception("Password reset database update failed")
        return jsonify({"message": "Password reset is temporarily unavailable."}), 503

    for previous_id, previous in list(password_reset_challenges.items()):
        if previous["email"] == challenge["email"]:
            del password_reset_challenges[previous_id]
    return jsonify({"success": True, "message": "Password reset successfully."}), 200
