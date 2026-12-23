/** E2E — القوائم (§١٠): القوائم الستّ، والإضافة داخل القائمة، والتعطيل، وما قبل الترحيل. */
import { test, expect, type Page } from "@playwright/test";

const FAKE_SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.mock",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer",
  user: { id: "user-1", email: "a@example.com", role: "authenticated" },
});
const item = (id: string, nameAr: string, isActive = true) => ({ id, nameAr, ordinal: 1, isActive });
const BASE = { nationalities: [item("n1", "السعودية")], schoolStages: [item("s1", "ابتدائي")], guardianRelations: [item("g1", "أب", false)] };
const PROFILE = { idType: [item("i1", "هوية وطنية")], familyStatus: [], entityType: [item("e1", "حلقة مسجد")] };

async function setup(page: Page, lists: unknown) {
  const sent: unknown[] = [];
  await page.addInitScript((session) => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      return key.startsWith("sb-") && key.endsWith("-auth-token") ? session : orig.call(this, key);
    };
  }, FAKE_SESSION);
  await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
  await page.route("**/api/me", (r) => r.fulfill({ json: { name: "المدير", roles: ["SUPER_ADMIN"] } }));
  await page.route("**/api/admin/lists", (r) => {
    if (r.request().method() === "GET") return r.fulfill({ json: lists });
    sent.push([r.request().method(), r.request().postDataJSON()]);
    return r.fulfill({ json: {} });
  });
  await page.goto("/admin/lists");
  return sent;
}

for (const width of [390, 1300]) {
  test(`القوائم الستّ والإضافة والتفعيل (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const sent = await setup(page, { ...BASE, profile: PROFILE });
    await expect(page.locator("[data-testid^=list-]")).toHaveCount(6);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByTestId("list-familyStatus").getByRole("textbox").fill("يعيش مع والديه");
    await page.getByTestId("list-familyStatus").getByRole("button", { name: "إضافة" }).click();
    await expect.poll(() => sent[0]).toEqual(["POST", { kind: "familyStatus", nameAr: "يعيش مع والديه" }]);
    await page.getByTestId("list-guardianRelation").getByRole("button", { name: "تفعيل" }).click();
    await expect.poll(() => sent[1]).toEqual(["PATCH", { kind: "guardianRelation", id: "g1", isActive: true }]);
  });
}

test("قبل الترحيل: القوائم الثلاث القديمة وتنبيه", async ({ page }) => {
  await setup(page, { ...BASE, profile: null });
  await expect(page.locator("[data-testid^=list-]")).toHaveCount(3);
  await expect(page.getByText("بعد تشغيل ترحيل بيانات الطالب")).toBeVisible();
});
