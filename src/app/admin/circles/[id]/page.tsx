import { redirect } from "next/navigation";

/** كانت صفحةً بزرّين؛ وصار ما فيها في بطاقة الحلقة؛ فاسم الحلقة أينما ضُغط يفتح شاشتها، والتعديل من «⋯». */
export default async function CircleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/admin/unified?circle=${(await params).id}`);
}
