import api from "./api";

export type NotificationType =
  | "student_question"
  | "student_message"
  | "new_students"
  | "new_feedback"
  | "class_soon"
  | "exam_soon"
  | "class_live"
  | "quick_question"
  | "new_answer"
  | "lecturer_message";

export type AppNotification = {
  id: string;
  type: NotificationType;
  at: string | null;
  href: string;
  startsAt?: string | null;
  count?: number;
  title?: string;
  className?: string;
  assessmentType?: "QUIZ" | "EXAM" | null;
};

export async function fetchNotifications(): Promise<AppNotification[]> {
  const response = await api.get<{ notifications: AppNotification[] }>("/notifications");
  return response.data.notifications ?? [];
}
