import { redirect } from "next/navigation";

/** كانت صفحةً بزرّين؛ وصار ما فيها في بطاقة الحلقة، فتُحوَّل الروابط القديمة إلى التعديل. */
export default async function CircleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/admin/circles/${(await params).id}/edit`);
}
