/**
 * PR-٢: بطاقات الحلقات — لقطات شاشة + لا تمرير أفقي
 */
import { test, expect } from "@playwright/test";
import * as path from "path";
import * as fs from "fs";

const FAKE_SESSION = JSON.stringify({
  access_token: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEiLCJleHAiOjk5OTk5OTk5OTl9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
  refresh_token: "mock", expires_at: 9999999999, token_type: "bearer",
  user: { id: "user-1", email: "admin@example.com", role: "authenticated" },
});

const MOCK_CIRCLES = [
  {
    id: "c-1", nameAr: "حلقة المسجد الكبير", timeSlot: "ASR", gender: "MALE",
    teacherName: "أحمد المعلّم",
    programCounts: [{ programKey: "MARAQI", n: 15 }, { programKey: "QAIDAH_MADANIYYAH", n: 3 }],
  },
  {
    id: "c-2", nameAr: "حلقة بنات العصر", timeSlot: "ASR", gender: "FEMALE",
    teacherName: "نورة المعلّمة",
    programCounts: [{ programKey: "MARAQI", n: 8 }],
  },
  {
    id: "c-3", nameAr: "حلقة المغرب", timeSlot: "MAGHRIB", gender: "MALE",
    teacherName: null,
    programCounts: [],
  },
];

test.describe("PR-٢: بطاقات الحلقات", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((session) => {
      const orig = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key: string) {
        if (key.startsWith("sb-") && key.endsWith("-auth-token")) return session;
        return orig.call(this, key);
      };
    }, FAKE_SESSION);
    await page.route("**supabase**", (r) => r.fulfill({ json: {} }));
    await page.route("**/api/me", (r) => r.fulfill({ json: { name: "المدير", roles: ["SUPER_ADMIN"], muddakirStaff: [] } }));
    await page.route("**/api/admin/circles", (r) => r.fulfill({ json: { circles: MOCK_CIRCLES, programs: [], teachers: [] } }));
  });

  const VIEWPORTS = [
    { name: "mobile-390", width: 390, height: 844 },
    { name: "desktop-1440", width: 1440, height: 900 },
  ];

  for (const vp of VIEWPORTS) {
    test(`لقطة شاشة ${vp.name} — بطاقات الحلقات`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/admin/circles");
      await expect(page.getByText("حلقة المسجد الكبير")).toBeVisible({ timeout: 10_000 });

      // لا تمرير أفقي
      const bodyScrollWidth = await page.evaluate(() => document.body.scrollWidth);
      expect(bodyScrollWidth).toBeLessThanOrEqual(vp.width + 1);

      const dir = path.join("test-results", "screenshots", "PR-2");
      fs.mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: path.join(dir, `circles-${vp.name}.png`), fullPage: false });
    });
  }

  test("البطاقة تحتوي على الاسم والوقت والمعلّم والبرامج والرابط", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/circles");
    await expect(page.getByText("حلقة المسجد الكبير")).toBeVisible({ timeout: 10_000 });

    // شارات البرامج
    await expect(page.getByText(/مراقي/).first()).toBeVisible();
    // رابط خريطة الضعف
    await expect(page.locator("a", { hasText: "خريطة الضعف" }).first()).toBeVisible();
    // اسم المعلّم
    await expect(page.getByText(/أحمد المعلّم/).first()).toBeVisible();
  });

  test("البطاقة لا تتجاوز ١٤٠، والحذف يعرض التعطيل أوّلاً ويُمنع والحلقة فيها طلاب", async ({ page }) => {
    const sent: { method: string; body: unknown }[] = [];
    await page.route("**/api/admin/circles/*", (r) => {
      sent.push({ method: r.request().method(), body: r.request().postDataJSON() });
      return r.fulfill({ status: 204 });
    });
    for (const width of [390, 1300]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/admin/circles");
      await expect(page.getByTestId("circle-card")).toHaveCount(3);
      for (const card of await page.getByTestId("circle-card").all()) expect((await card.boundingBox())!.height).toBeLessThanOrEqual(140);
    }
    const menuOf = (name: string) => page.getByTestId("circle-card").filter({ hasText: name }).getByRole("button");
    await menuOf("حلقة المسجد الكبير").click();
    await page.getByRole("menuitem", { name: "حذف" }).click();
    await expect(page.getByRole("button", { name: "احذفها إلى الأرشيف" })).toBeDisabled();
    await page.getByRole("button", { name: "عطّلها بدل الحذف" }).click();
    await expect.poll(() => sent).toEqual([{ method: "PATCH", body: { disabled: true } }]);

    await menuOf("حلقة المغرب").click();
    await page.getByRole("menuitem", { name: "حذف" }).click();
    await page.getByRole("button", { name: "احذفها إلى الأرشيف" }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1].method).toBe("DELETE");
  });

  test("نهاية الحلقة الخاصّة تُحفظ من نموذج التعديل", async ({ page }) => {
    let body: unknown;
    await page.route("**/api/admin/circles/c-1", (r) => {
      if (r.request().method() === "GET") return r.fulfill({ json: { circle: { id: "c-1", nameAr: "حلقة تجريبية", timeSlot: "ASR", gender: "MALE", location: null, teacherId: null, teacherName: null, endTime: null } } });
      body = r.request().postDataJSON();
      return r.fulfill({ status: 204 });
    });
    await page.goto("/admin/circles/c-1/edit");
    await page.locator("input[name=endTime]").fill("17:15");
    await page.getByRole("button", { name: "حفظ" }).click();
    await expect.poll(() => body).toMatchObject({ endTime: "17:15", nameAr: "حلقة تجريبية" });
  });
});
