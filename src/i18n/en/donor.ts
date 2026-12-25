import type { donorAr } from "@/i18n/ar/donor";

export const donorEn: Record<keyof typeof donorAr, string> = {
  pageTitle: "Donor board",
  pageSubtitle: "Combined figures, without personal details",
  cardStudents: "Active students",
  cardCircles: "Active circles",
  cardAttendance30: "Attendance (30 days)",
  cardMastered30: "Mastered memorization sessions (30 days)",
  cardKhatm: "Students who completed the Qur’an",
  trendTitle: "Monthly trend",
  trendColMonth: "Month",
  trendColAttendance: "Attendance records",
  trendColPresent: "Present",
  trendColSessions: "Sessions",
  trendColRate: "Attendance rate",
  noData: "No data available",
  loading: "Loading…",
  errLoad: "Could not load the statistics",
  unit_students: "students",
  unit_circles: "circles",
  unit_sessions: "sessions",
};
