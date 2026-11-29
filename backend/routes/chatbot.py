"""POST /chatbot/message — trợ lý ClassBridge cho giảng viên và sinh viên."""

from flask import Blueprint, jsonify, request
from flask_jwt_extended import jwt_required

import chatbot_service
from auth_utils import LECTURER_ROLE, STUDENT_ROLES, current_role, role_denied


chatbot_bp = Blueprint("chatbot", __name__, url_prefix="/chatbot")


@chatbot_bp.route("/message", methods=["POST"])
@jwt_required()
def chatbot_message():
    denied = role_denied(LECTURER_ROLE, *STUDENT_ROLES)
    if denied:
        return denied

    body = request.get_json(silent=True)
    message = body.get("message") if isinstance(body, dict) else None
    if not isinstance(message, str) or not message.strip():
        return jsonify({"message": "Vui lòng nhập nội dung câu hỏi."}), 400
    if len(message) > chatbot_service.MAX_MESSAGE_LENGTH:
        return jsonify({"message": "Câu hỏi quá dài."}), 400

    language = body.get("language") if body.get("language") in ("vi", "en") else "vi"
    role = chatbot_service.LECTURER if current_role() == LECTURER_ROLE else chatbot_service.STUDENT
    return jsonify(chatbot_service.reply(message, role, language))


@chatbot_bp.route("/suggestions", methods=["GET"])
@jwt_required()
def chatbot_suggestions():
    denied = role_denied(LECTURER_ROLE, *STUDENT_ROLES)
    if denied:
        return denied

    language = "en" if request.args.get("language") == "en" else "vi"
    role = chatbot_service.LECTURER if current_role() == LECTURER_ROLE else chatbot_service.STUDENT
    return jsonify({"suggestions": chatbot_service.SUGGESTIONS[role][language]})
