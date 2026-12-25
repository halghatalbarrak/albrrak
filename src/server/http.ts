import { AuthenticationError, AuthorizationError, ValidationError } from "./errors";
import { t } from "@/i18n";
import { serverLocale } from "@/i18n/server";

// تحويل أخطاء المجال إلى استجابات HTTP متّسقة.
//   AuthenticationError ⟵ 401 (لا مصادقة صالحة)
//   AuthorizationError  ⟵ 403 (تجاوز قاعدة تحكّم)
//   ValidationError     ⟵ 400 (إدخال/قاعدة عمل)
//   غير ذلك             ⟵ 500 (بلا تفاصيل)
//
// النصّ بلغة الطلب من مفتاح الخطأ، ويُصدَّر المفتاح بجانبه فتُطابقه الواجهة به لا بالنصّ.

/** نصّ خطأ المجال بلغة الطلب، ولغيره نصٌّ عامّ. رسالةٌ خاصّةٌ بمفتاحٍ تبقى كما هي في العربية. */
export async function errorText(e: unknown): Promise<string> {
  const locale = await serverLocale();
  if (!(e instanceof AuthenticationError || e instanceof AuthorizationError || e instanceof ValidationError)) return t(locale, "errors", "internal");
  return locale === "ar" || !e.key ? e.message : t(locale, "errors", e.key);
}

export async function errorResponse(e: unknown): Promise<Response> {
  if (e instanceof AuthenticationError) {
    return Response.json({ error: await errorText(e), key: e.key }, { status: 401 });
  }
  if (e instanceof AuthorizationError) {
    return Response.json({ error: await errorText(e), key: e.key }, { status: 403 });
  }
  if (e instanceof ValidationError) {
    return Response.json({ error: await errorText(e), key: e.key, field: e.field }, { status: 400 });
  }
  // خطأ غير متوقّع (500): يُسجَّل في السجل ليظهر في Vercel Logs — لتشخيص السبب.
  // رسائل أخطاء Prisma تُخفي بيانات الاعتماد، فلا يتسرّب سرّ. الرد للعميل عامّ.
  console.error(
    "[500] unhandled route error:",
    e instanceof Error ? `${e.name}: ${e.message}` : String(e),
  );
  return Response.json({ error: await errorText(e), key: "internal" }, { status: 500 });
}
