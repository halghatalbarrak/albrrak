// وضع التجربة — يعمل فقط عند DEMO_MODE=1 على فرع demo/* في بيئة Preview.
// لا يعمل أبداً في Production.

export function isDemoMode(): boolean {
  if (process.env.VERCEL_ENV === "production") return false;
  if (process.env.DEMO_MODE !== "1") return false;
  const branch = process.env.VERCEL_GIT_COMMIT_REF ?? process.env.BRANCH ?? "";
  return branch.startsWith("demo/");
}

/** يُرجع دور المستخدم من كوكي الجلسة التجريبية (أو null إن لم يوجد). */
export function getDemoRole(req: Request): string | null {
  const cookie = req.headers.get("cookie") ?? "";
  const match = cookie.match(/demo-role=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

/** يُرجع معرِّف المستخدم التجريبي من الكوكي (ثابت بالدور). */
export function getDemoUserId(role: string): string {
  return `demo-${role.toLowerCase().replace(/_/g, "-")}`;
}
