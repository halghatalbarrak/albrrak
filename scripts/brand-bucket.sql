-- مخزن صور المنصّة «brand»: قراءةٌ عامّة، وكتابةٌ للخادم وحده.
-- يُشغَّل مرّةً واحدة بإذن المدير من Supabase ← SQL Editor، بعد ترحيل BrandAsset. لا يشغّله أيّ workflow.
-- لا تُنشأ سياسةٌ على storage.objects: فلا يكتب فيه إلّا service role، والقراءة من كونه عامّاً.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brand', 'brand', true, 2097152, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;
