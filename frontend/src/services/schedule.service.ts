import api from "./api";

export type ScheduleType = "CLASS" | "QUIZ" | "EXAM" | "OTHER";

export type ScheduleItem = {
  id: string;
  type: ScheduleType;
  title: string;
  description: string;
  roomName: string;
  meetingUrl: string;
  startsAt: string;
  endsAt: string;
  status: string;
  classId: string;
  classCode: string;
  className: string;
  instructor: string;
  sessionId: string | null;
  sessionStatus: string | null;
  deliveryMode: "ONLINE" | "OFFLINE" | null;
};

export type NewAssessment = {
  classId: string;
  type: "QUIZ" | "EXAM";
  title: string;
  startAt: string;
  endAt: string;
  roomName?: string;
  description?: string;
};

export async function fetchSchedule(
  start: Date,
  end: Date,
  types: ScheduleType[] = ["CLASS"],
): Promise<ScheduleItem[]> {
  const response = await api.get<{ items: ScheduleItem[] }>("/auth/lecturer/schedule", {
    params: { start: start.toISOString(), end: end.toISOString(), types: types.join(",") },
  });
  return response.data.items ?? [];
}

export async function fetchAssessments(): Promise<ScheduleItem[]> {
  const response = await api.get<{ items: ScheduleItem[] }>("/auth/lecturer/assessments");
  return response.data.items ?? [];
}

export async function createAssessment(input: NewAssessment): Promise<ScheduleItem> {
  const response = await api.post<{ item: ScheduleItem }>("/auth/lecturer/assessments", input);
  return response.data.item;
}

export async function cancelAssessment(id: string): Promise<void> {
  await api.delete(`/auth/lecturer/assessments/${encodeURIComponent(id)}`);
}

/** Đường dẫn để vào/mở buổi học tương ứng với lịch. */
export function sessionHref(item: ScheduleItem): string | null {
  if (!item.sessionId) return null;
  if (item.sessionStatus === "LIVE") return `/dashboard/teacher?session=${encodeURIComponent(item.sessionId)}`;
  const state = item.sessionStatus === "ENDED" || item.sessionStatus === "CANCELLED" ? "ended" : "upcoming";
  return `/giangvien/classroom/${encodeURIComponent(item.sessionId)}?status=${state}`;
}
