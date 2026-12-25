import { describe, expect, it } from "vitest";

import { pickActiveWindow, weekdayOf } from "@/lib/display-schedule";
import { madinahPrayerMs } from "../display/prayer-times";

// اختيار المقطع الجاري على الشاشة: البداية شاملة والنهاية حصريّة (تفصيل الجدول في display-auto.test.ts).

const D = "2026-05-10";
const p = madinahPrayerMs(D);
const asr = { startMs: p.ASR, endMs: p.MAGHRIB }, maghrib = { startMs: p.MAGHRIB, endMs: p.ISHA };

describe("المقطع الجاري", () => {
  it("داخل النافذة وعند حدّيها", () => {
    expect(pickActiveWindow([asr, maghrib], p.ASR)).toBe(asr);
    expect(pickActiveWindow([asr, maghrib], p.MAGHRIB - 1)).toBe(asr);
    expect(pickActiveWindow([asr, maghrib], p.MAGHRIB)).toBe(maghrib);
  });
  it("خارج النوافذ كلّها ⟵ null", () => {
    expect(pickActiveWindow([asr, maghrib], p.ASR - 1)).toBeNull();
    expect(pickActiveWindow([asr, maghrib], p.ISHA)).toBeNull();
  });
  it("يوم الأسبوع من التاريخ نفسه", () => expect(weekdayOf(D)).toBe(0));
});
