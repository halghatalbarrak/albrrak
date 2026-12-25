import { redirect } from "next/navigation";

/** «قفل الحضور» اندمج في الاعتمادات: طلبات الفتح، والأيّام بلا اعتماد، والمهلة. */
export default function AttendanceLockPage() {
  redirect("/admin/approvals");
}
