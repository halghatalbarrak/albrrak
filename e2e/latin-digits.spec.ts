import { expect, test } from "@playwright/test";

// صفحة عامّة: تكفي لما يفعله المحوّل في كلّ الصفحات.
test("الكتابة بالأرقام العربيّة تصير إنجليزيّة، والمحفوظ بها يُعرض بالإنجليزيّة", async ({ page }) => {
  await page.goto("/login");
  const phone = page.locator("input:not([type=password])").first();
  await phone.fill("٠٥٠٠٠٠٠٠٠٩");
  await expect(phone).toHaveValue("0500000009");

  // حقل الأرقام يرفض «٥» لولا التحويل قبل الكتابة.
  await page.evaluate(() => { const i = document.createElement("input"); i.type = "number"; i.id = "n"; document.body.append(i); });
  await page.locator("#n").focus();
  await page.keyboard.insertText("١٥");
  await expect(page.locator("#n")).toHaveValue("15");

  await page.evaluate(() => {
    const p = document.createElement("p");
    p.id = "saved"; p.title = "٤ أيام"; p.textContent = "حفظ ٧٫٥٪ من ١٬٢٣٤ في حلقة ٣";
    document.body.append(p);
    const kept = document.createElement("p");
    kept.id = "kept"; kept.dataset.keepDigits = ""; kept.textContent = "آية ٣";
    document.body.append(kept);
  });
  await expect(page.locator("#saved")).toHaveText("حفظ 7.5% من 1,234 في حلقة 3");
  await expect(page.locator("#saved")).toHaveAttribute("title", "4 أيام");
  await expect(page.locator("#kept")).toHaveText("آية ٣");
});

test("كلمة السرّ لا تُحوَّل", async ({ page }) => {
  await page.goto("/login");
  const password = page.locator("input[type=password]").first();
  await password.fill("سر١٢٣");
  await expect(password).toHaveValue("سر١٢٣");
});
