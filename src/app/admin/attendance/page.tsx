import { redirect } from "next/navigation";

/** «الحضور والغياب» اندمجت في الشاشة الموحّدة: اليوم وما مضى، والحفظ بلا اتّصال. */
export default function AttendancePage() {
  redirect("/admin/unified");
}
