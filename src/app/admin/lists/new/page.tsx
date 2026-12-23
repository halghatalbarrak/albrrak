import { redirect } from "next/navigation";

/** الإضافة صارت داخل كلّ قائمة، فتُحوَّل الروابط القديمة. */
export default function NewListItemPage() {
  redirect("/admin/lists");
}
