export type ClassItem = {
  id: string;
  name: string;
  courseCode: string;
  courseName: string;
  classCode: string;
  description?: string;
  studentCount?: number;
  hours?: number;
  hoursLearned?: number;
  totalOccurrences?: number;
  elapsedOccurrences?: number;
  classTime?: string;
  startTime?: string;
  endTime?: string;
  weekday?: string;
};

export type ClassSessionItem = {
  id: string;
  title: string;
  room: string;
  weekday: string;
  weekdayCode: string;
  dateLabel?: string;
  recurring: boolean;
  startTimeLabel: string;
  endTimeLabel: string;
  hasSlides: boolean;
};
