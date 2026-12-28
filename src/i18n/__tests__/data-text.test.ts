import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dataText } from "../data-text";
import { t } from "../index";

const jar = vi.hoisted(() => ({ locale: undefined as string | undefined }));
vi.mock("next/headers", () => ({ cookies: async () => { if (!jar.locale) throw new Error("خارج الطلب"); return { get: () => ({ value: jar.locale }) }; } }));
afterEach(() => { jar.locale = undefined; });

const of = (locale: "ar" | "en" | "ru") => (v: string) => dataText(v, locale, (k) => t(locale, "data", k));

describe("القيم المحفوظة بالعربية تُعرض بلغة القارئ", () => {
  it("بالعربية كما هي حرفيّاً", () => {
    expect(of("ar")("المرحلة الأصلية الأولى")).toBe("المرحلة الأصلية الأولى");
  });
  it("قيمةٌ مبذورة، ولو اختلف تشكيلها", () => {
    expect(of("en")("مُدَّكِر")).toBe("Muddakir");
    expect(of("ru")("مُدَّكِر")).toBe("Муддакир");
  });
  it("اسم سورة، ونطاق مرحلةٍ فرعيّة", () => {
    expect(of("en")("البقرة")).not.toMatch(/[\u0600-\u06FF]/);
    expect(of("ru")("البقرة 1 - البقرة 74")).toMatch(/^[^\u0600-\u06FF]+ 1 – [^\u0600-\u06FF]+ 74$/);
  });
  it("ما أدخله الناس يبقى كما أُدخل، ولو سبقه نصٌّ ثابت", () => {
    expect(of("en")("حلقة المسجد الكبير")).toBe("حلقة المسجد الكبير");
    expect(of("en")("جَنْي: كرة قدم")).toBe("Picked: كرة قدم");
  });
});

describe("الاسم القديم «اليوم القرآنيّ» المحفوظ في القاعدة", () => {
  it("يُعرض «برنامج الحصاد» بكلّ لغة، وبند «الحصاد» «اختبارات الحصاد»", () => {
    for (const old of ["اليوم القرآني", "اليوم القرآنيّ"]) expect(of("ar")(old)).toBe("برنامج الحصاد");
    expect(of("ar")("الغياب عن اليوم القرآني")).toBe("الغياب عن برنامج الحصاد");
    expect([of("en")("اليوم القرآني"), of("ru")("اليوم القرآني")]).toEqual(["Harvest Program", "Программа «Жатва»"]);
    expect([of("ar")("الحصاد"), of("en")("الحصاد"), of("ar")("حصاد الحزب")]).toEqual(["اختبارات الحصاد", "Harvest Tests", "حصاد الحزب"]);
  });
  it("لا يرد المصطلح الممنوع في أيّ قاموس", () => {
    for (const l of ["ar", "en", "ru"]) for (const f of readdirSync(`src/i18n/${l}`)) {
      const text = readFileSync(`src/i18n/${l}/${f}`, "utf8").normalize("NFC").replace(/[\u064B-\u0652]/g, "");
      expect(text, `${l}/${f}`).not.toMatch(/اليوم القرآني|يوم قرآني|أيام قرآنية|الأيام القرآنية|Qur.?an day|Д(ень|ня|не|ни|ней) Корана/i);
    }
  });
});

describe("نصوص الخادم بلغة الطلب", () => {
  it("خارج الطلبات: العربية", async () => {
    const { serverLocale } = await import("../server");
    expect(await serverLocale()).toBe("ar");
  });
  it("رسالة الخطأ بلغة القارئ ومفتاحها ثابت", async () => {
    const { errorResponse } = await import("@/server/http");
    const { verr } = await import("@/server/errors");
    jar.locale = "ru";
    const body = (await (await errorResponse(verr("studentNotFound"))).json()) as { error: string; key: string };
    expect(body.key).toBe("studentNotFound");
    expect(body.error).toBe(t("ru", "errors", "studentNotFound"));
    expect(body.error).not.toMatch(/[\u0600-\u06FF]/);
  });
});
