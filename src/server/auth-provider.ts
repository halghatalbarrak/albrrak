// منفذ إنشاء مستخدم المصادقة (Supabase auth.users). يُحقَن ليُختبَر بمزوّر مزيّف.
export interface AuthProvider {
  createAuthUser(args: {
    email: string;
    phone: string;
  }): Promise<{ authId: string }>;
  /** يضبط كلمة سرّ مستخدم المصادقة (عند التفعيل/إعادة التعيين). */
  setPassword(args: { authId: string; password: string }): Promise<void>;
  /** يحذف مستخدم المصادقة — للتعويض إن فشل حفظ المستخدم بعد إنشاء حساب الدخول. */
  deleteAuthUser(args: { authId: string }): Promise<void>;
  /** يغيّر بريد الدخول (المشتقّ من الجوال) حين يتغيّر الجوال، وإلّا بقي الدخول بالقديم. */
  updateEmail(args: { authId: string; email: string }): Promise<void>;
  /** معرّف حسابٍ موجودٍ في خدمة الدخول ببريده. */
  findAuthUser(args: { email: string }): Promise<{ authId: string }>;
  /** يولّد رابط دخولٍ سحريًّا لمستخدمٍ بعينه (بريده المشتقّ من الجوال). */
  generateMagicLink(args: { email: string; redirectTo: string }): Promise<{ actionLink: string }>;
}

/** نداء Supabase Admin API — يحتاج URL + SERVICE_ROLE_KEY + شبكة. */
function admin(method: "POST" | "PUT" | "DELETE", path: string, body?: object): Promise<Response> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase Admin غير مضبوط (URL / SERVICE_ROLE_KEY).");
  return fetch(`${url}/auth/v1/admin/${path}`, {
    method,
    // المفتاح الجديد (sb_secret_…) ليس JWT ⟵ يُرسَل apikey أيضًا (لا Bearer وحده).
    headers: { "content-type": "application/json", apikey: key, authorization: `Bearer ${key}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

/** خطأٌ برمز الحالة (التكرار يُعرف به) وأوّل نصّ الردّ للتشخيص. */
const failed = (what: string, status: number, text = ""): Error =>
  Object.assign(new Error(`${what}: HTTP ${status}${text ? " — " + text.slice(0, 300) : ""}`), { status });
const textOf = (res: Response): Promise<string> => res.text().catch(() => "");

// تطبيق الإنتاج (لا يُشغَّل في بيئة محجوبة؛ يُستبدَل بمزوّر مزيّف في الاختبار).
export const supabaseAuthProvider: AuthProvider = {
  async createAuthUser({ email, phone }) {
    let res = await admin("POST", "users", { email, phone, email_confirm: true });
    let text = res.ok ? "" : await textOf(res);
    // الدخول بالبريد المشتقّ وحده؛ فجوالٌ محجوزٌ في حسابٍ آخر هناك لا يمنع إنشاء الحساب.
    if (!res.ok && text.includes("phone_exists")) {
      res = await admin("POST", "users", { email, email_confirm: true });
      text = res.ok ? "" : await textOf(res);
    }
    if (!res.ok) throw failed("فشل إنشاء مستخدم المصادقة", res.status, text);
    return { authId: ((await res.json()) as { id: string }).id };
  },

  async setPassword({ authId, password }) {
    const res = await admin("PUT", `users/${authId}`, { password });
    if (!res.ok) throw failed("فشل ضبط كلمة السرّ", res.status);
  },

  async deleteAuthUser({ authId }) {
    const res = await admin("DELETE", `users/${authId}`);
    if (!res.ok) throw failed("فشل حذف مستخدم المصادقة", res.status);
  },

  async updateEmail({ authId, email }) {
    const res = await admin("PUT", `users/${authId}`, { email, email_confirm: true });
    if (!res.ok) throw failed("فشل تغيير بريد الدخول", res.status);
  },

  async findAuthUser({ email }) {
    // توليد رابطٍ لبريدٍ قائم يعيد صاحبه؛ والرابط نفسه يُهمَل ولا يُرسَل.
    const res = await admin("POST", "generate_link", { type: "magiclink", email });
    const id = res.ok ? ((await res.json()) as { id?: string }).id : undefined;
    if (!id) throw failed("فشل إيجاد حساب الدخول", res.status);
    return { authId: id };
  },

  async generateMagicLink({ email, redirectTo }) {
    const res = await admin("POST", "generate_link", { type: "magiclink", email, options: { redirect_to: redirectTo } });
    if (!res.ok) throw failed("فشل توليد رابط الدخول", res.status, await textOf(res));
    return { actionLink: ((await res.json()) as { action_link: string }).action_link };
  },
};

export const defaultAuthProvider: AuthProvider = supabaseAuthProvider;
