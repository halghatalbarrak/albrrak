import { afterEach, describe, expect, it, vi } from "vitest";

import { isDemoMode } from "../demo-mode";

// الغرض: إثبات أنّ isDemoMode() يشترط الثلاثة معاً:
//   DEMO_MODE=1  +  VERCEL_ENV ≠ production  +  فرع يبدأ بـ demo/
// وأنّ غياب أيٍّ منها يُعيد false صريحاً — حتى مع كوكي demo-role يدوي.

describe("isDemoMode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("false إذا غاب DEMO_MODE (الحالة الافتراضية — الإنتاج وكل البيئات العادية)", () => {
    vi.stubEnv("DEMO_MODE", "");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "demo/preview");
    expect(isDemoMode()).toBe(false);
  });

  it("false إذا كانت VERCEL_ENV=production حتى مع DEMO_MODE=1", () => {
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "demo/preview");
    expect(isDemoMode()).toBe(false);
  });

  it("false إذا كان الفرع main وليس demo/*", () => {
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "main");
    expect(isDemoMode()).toBe(false);
  });

  it("false إذا كان الفرع feat/demo (يشبه الاسم ولكن لا يبدأ بـ demo/)", () => {
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "feat/demo");
    expect(isDemoMode()).toBe(false);
  });

  it("true فقط حين تتحقق الثلاثة معاً", () => {
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "demo/preview");
    expect(isDemoMode()).toBe(true);
  });

  it("true مع أيّ فرع يبدأ بـ demo/", () => {
    vi.stubEnv("DEMO_MODE", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "demo/feature-x");
    expect(isDemoMode()).toBe(true);
  });
});
