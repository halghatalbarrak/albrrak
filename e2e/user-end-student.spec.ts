import { expect, test, type Page } from "@playwright/test";

// بيانات وهميّة.
const SESSION = JSON.stringify({ access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.x", refresh_token: "m", expires_at: 9999999999, token_type: "bearer", user: { id: "user-1", email: "a@example.com", role: "authenticated" } });
const base = { email: null, isActive: true, birthDate: "1995-01-01", linkedChildren: [], isNameless: false };
const HAFIZ = { ...base, id: "u1", name: "حافظ تجريبيّ", phone: "+966500000001", roles: ["STUDENT", "ARIF"], isStudent: true, isMuddakirHafiz: true, muddakirStaff: ["ADMIN", "SUPERVISOR"] };
const RECORDS = { hafiz: true, student: true, lastDay: "2026-12-20", counts: { faces: 120, days: 40, sessions: 0, errors: 3, tests: 0, certificates: 0, attendance: 0, points: 250, pointMoves: 30, purchases: 0, children: 0, supervised: 0 } };

async function open(page: Page, item: string) {
  const sent: unknown[] = [];
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) { return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key); };
  }, SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "المدير", roles: ["SUPER_ADMIN"], muddakirStaff: [] } }));
  await page.route("**/api/admin/users", (r) => r.fulfill({ json: { users: [HAFIZ] } }));
  await page.route("**/api/admin/users/u1", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: RECORDS });
    sent.push(r.request().postDataJSON());
    return r.fulfill({ json: {} });
  });
  await page.goto("/admin/users");
  await page.getByRole("button", { name: "إجراءات" }).first().click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
  return sent;
}
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

test("إداريّ فقط: ينهي صفة الحافظ والعريف في حفظٍ واحد", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sent = await open(page, "الأدوار");
  await expect(page.getByTestId("records")).toContainText("120");
  await page.getByTestId("end-student").check();
  await page.getByRole("checkbox", { name: "عريف" }).uncheck();
  await shot(page, "roles");
  await page.getByRole("button", { name: "حفظ" }).click();
  await expect.poll(() => sent).toEqual([{ roles: [], muddakirRoles: ["ADMIN"], endStudent: true }]);
});

test("التعطيل يعرض ما في الحساب أوّلاً", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sent = await open(page, "تعطيل");
  await expect(page.getByTestId("records")).toContainText("250");
  expect(sent).toEqual([]);
  await shot(page, "disable");
  await page.getByRole("button", { name: "تعطيل", exact: true }).click();
  await expect.poll(() => sent).toEqual([{ isActive: false }]);
});

test("«ما في الحساب» للاطّلاع وحده", async ({ page }) => {
  const sent = await open(page, "ما في الحساب");
  await expect(page.getByTestId("records")).toContainText("2026-12-20");
  await page.getByRole("button", { name: "إغلاق" }).last().click();
  expect(sent).toEqual([]);
});
