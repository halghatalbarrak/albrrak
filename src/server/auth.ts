import {
  createRemoteJWKSet,
  decodeProtectedHeader,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";
import { Role, type PrismaClient } from "@prisma/client";
import { KID_COOKIE } from "@/lib/kid-cookie";
import { prisma } from "@/lib/prisma";
import { computeAge } from "./age-policy";
import { AuthenticationError, aerr, authErr } from "./errors";
import { enterRequestContext, setImpersonator } from "./request-context";
import { parseImpCookie, verifyImpersonation } from "./impersonation";

// المصادقة الحقيقية: JWT من Supabase Auth. الدخول يقع في المتصفّح عبر supabase-js
// ولا يمرّ بخادمنا — فأول تحقّقٍ فعليّ هو هنا. Supabase قد يوقّع بمفتاحٍ غير متماثل
// (ES256/RS256 عبر JWKS) أو بسرٍّ مشترك (HS256). ندعم الحالتين ونوزّع حسب alg.
// المسار: Authorization: Bearer <jwt> ← تحقّق التوقيع ← sub ← User.authId ← الأدوار.

export interface Actor {
  /** الهويّة الفعليّة: المنتحَل أثناء انتحال، وإلا الفاعل الحقيقيّ. الأفعال تُنفَّذ بها. */
  id: string;
  /** الأدوار الفعليّة (أدوار المنتحَل أثناء انتحال). التحكّم يقوم عليها. */
  roles: Role[];
  /** الفاعل الحقيقيّ (الداخل فعلاً) — **دائمًا محفوظ**. = id عند عدم الانتحال. */
  realActorId: string;
  /** أهذا الطلب أثناء انتحال؟ */
  impersonating: boolean;
  /** جلسة معاينة للقراءة فقط (ro=1) — كل كتابةٍ تُعيد 403. */
  previewMode: boolean;
}

/** يرمي 403 إن كانت الجلسة وضع معاينة (للقراءة فقط). يُستعمَل في مسارات الكتابة التي تعتمد requireAuth مباشرةً. */
export function assertNotPreview(actor: Actor): void {
  if (actor.previewMode) throw aerr("previewModeReadOnly");
}

/** السرّ المشترك (HS256) — مسارٌ بديل تحتاجه الاختبارات (بلا شبكة). */
function hsSecret(): Uint8Array | null {
  const s = process.env.SUPABASE_JWT_SECRET;
  return s ? new TextEncoder().encode(s) : null;
}

/** مجموعة مفاتيح JWKS البعيدة (غير المتماثلة) — تُنشأ مرّةً وتُخزَّن (لا جلبٌ في كل طلب). */
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
function remoteJwks() {
  if (!jwks) {
    const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "").replace(
      /\/$/,
      "",
    );
    if (!base) {
      throw authErr("noSupabaseJwks");
    }
    jwks = createRemoteJWKSet(new URL(`${base}/auth/v1/.well-known/jwks.json`));
  }
  return jwks;
}

/**
 * يختار مفتاح التحقّق حسب خوارزمية الرمز:
 *   HS*      ⟵ السرّ المشترك (متماثل)
 *   غير ذلك  ⟵ JWKS البعيدة (ES256/RS256 غير متماثلة)
 */
export const defaultGetKey: JWTVerifyGetKey = (header, input) => {
  if ((header.alg ?? "").startsWith("HS")) {
    const s = hsSecret();
    if (!s) throw authErr("hs256NeedsSecret");
    return Promise.resolve(s);
  }
  return remoteJwks()(header, input);
};

/**
 * يتحقّق من رمزٍ ويعيد sub، أو يرمي AuthenticationError.
 * getKey قابل للحقن (الاختبار يميّز HS256 من ES256 بلا شبكة).
 * عند الرفض: سطر تشخيصٍ يبيّن alg وسبب الرفض — بلا كشف الرمز.
 */
export async function verifyJwtSub(
  token: string,
  getKey: JWTVerifyGetKey = defaultGetKey,
): Promise<string> {
  try {
    const { payload } = await jwtVerify(token, getKey);
    if (typeof payload.sub !== "string" || payload.sub === "") {
      throw authErr("tokenNoSubject");
    }
    return payload.sub;
  } catch (e) {
    if (e instanceof AuthenticationError) throw e;
    let alg = "?";
    try {
      alg = decodeProtectedHeader(token).alg ?? "?";
    } catch {
      /* رمزٌ غير قابل للتحليل أصلًا */
    }
    const reason = e instanceof Error ? `${e.name}` : String(e);
    // تشخيص: لماذا رُفض التحقّق بالضبط — بلا كشف الرمز أو محتواه.
    console.error(`[auth] رفض التحقّق: alg=${alg} reason=${reason}`);
    throw authErr("invalidAuthToken");
  }
}

/** يتحقّق من JWT في الترويسة ويعيد sub، أو يرمي AuthenticationError (⟵ 401). */
async function verifiedSub(req: Request): Promise<string> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) throw authErr("noAuthToken");
  return verifyJwtSub(token);
}

/**
 * الهوية الكاملة: JWT.sub ← authId ← User فعّال ← الأدوار.
 * لا JWT/غير صالح ⟵ 401. مستخدم غير موجود أو معطَّل ⟵ 403.
 * (دون ١٣ لا authId ⟵ لا sub يحلّ إليه ⟵ يستحيل انتحاله بنيةً — م٤.)
 */
export async function requireAuth(
  req: Request,
  db: PrismaClient = prisma,
): Promise<Actor> {
  // **يُدخَل سياق الطلب تزامنيًّا هنا — قبل أيّ await** — فيقع في سياق المعالج فيرثه كلّ
  // ما بعده، فيُختَم كلّ حدثٍ لاحقٍ بالفاعل الحقيقيّ عند الانتحال (بلا لمس المعالجات).
  enterRequestContext();

  // متصفّحٌ في وضع الطالب: لا حساب فيه لأحد، ولو حمل رمز دخول (وقبله middleware.ts).
  if ((req.headers.get("cookie") ?? "").includes(`${KID_COOKIE}=`)) throw aerr("kidModeLocked");

  const sub = await verifiedSub(req);
  const realUser = await db.user.findUnique({
    where: { authId: sub },
    select: { id: true, roles: true, isActive: true, birthDate: true },
  });
  if (!realUser || !realUser.isActive) {
    throw aerr("accountMissingOrDisabled");
  }
  // م٤: من دون ١٣ ليس له دخول — يُعامَل كحسابٍ معطَّل
  if (realUser.birthDate && computeAge(realUser.birthDate, new Date()) < 13) {
    throw aerr("accountMissingOrDisabled");
  }

  // انتحالٌ نشط؟ حالتان:
  //   ro=1  (معاينة): SUPER_ADMIN أو CIRCLE_MANAGER — قراءةٌ فقط، يُرفض أيّ تعديل.
  //   ro=∅  (كامل):  TECH_ADMIN — الأفعال تُنفَّذ باسم المنتحَل.
  // فشلٌ آمن نحو الهويّة الحقيقيّة (لا نحو صلاحيّةٍ أعلى). لا تلاعبٌ من المتصفّح.
  const cookie = parseImpCookie(req.headers.get("cookie"));
  const payload = cookie ? verifyImpersonation(cookie) : null;
  if (payload && payload.act === realUser.id) {
    const isPreview = payload.ro === 1;
    const canFull = realUser.roles.includes(Role.TECH_ADMIN);
    const canPreview = realUser.roles.some((r) => r === Role.SUPER_ADMIN || r === Role.CIRCLE_MANAGER);
    if ((isPreview && canPreview) || (!isPreview && canFull)) {
      const target = await db.user.findUnique({
        where: { id: payload.imp },
        select: { id: true, roles: true, isActive: true },
      });
      if (target && target.isActive && !target.roles.includes(Role.TECH_ADMIN)) {
        setImpersonator(realUser.id);
        const actor: Actor = {
          id: target.id, roles: target.roles, realActorId: realUser.id,
          impersonating: true, previewMode: isPreview,
        };
        // حصار الكتابة في وضع المعاينة: كلّ POST/PUT/PATCH/DELETE ⟵ 403.
        const method = req.method?.toUpperCase() ?? "GET";
        if (isPreview && method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
          throw aerr("previewModeReadOnly");
        }
        return actor;
      }
    }
  }

  setImpersonator(null);
  return { id: realUser.id, roles: realUser.roles, realActorId: realUser.id, impersonating: false, previewMode: false };
}

/** يتطلّب مصادقة + أحد الأدوار. غير المخوّل ⟵ 403. */
export async function requireRoles(
  req: Request,
  roles: Role[],
  db: PrismaClient = prisma,
): Promise<Actor> {
  const actor = await requireAuth(req, db);
  if (!actor.roles.some((r) => roles.includes(r))) {
    throw aerr("notAuthorized");
  }
  return actor;
}
