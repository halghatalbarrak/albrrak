import { redirect } from "next/navigation";

/** «حصاد المرحلة» (§١٤) حلّ محلّ شاشة اختبار المرحلة. */
export default function StageExamPage() {
  redirect("/admin/hasad?tab=APPROVAL");
}
