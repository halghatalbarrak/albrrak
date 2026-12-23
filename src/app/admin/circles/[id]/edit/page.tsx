import { CircleForm } from "../../_CircleForm";

export default async function EditCirclePage({ params }: { params: Promise<{ id: string }> }) {
  return <CircleForm id={(await params).id} />;
}
