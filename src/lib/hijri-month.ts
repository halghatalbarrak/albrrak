// الشهر الهجريّ (أمّ القرى) الذي يقع فيه يومٌ مدنيّ — لأعمدة جدول رفع المعلّمين. دوالّ نقيّة.
const DAY_MS = 86_400_000;

export const addDays = (iso: string, n: number): string =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

const FMT = new Intl.DateTimeFormat("en-US-u-ca-islamic-umalqura-nu-latn", {
  timeZone: "UTC", day: "numeric", month: "numeric", year: "numeric",
});

export interface HijriParts { day: number; month: number; year: number }

export function hijriParts(iso: string): HijriParts {
  const p = FMT.formatToParts(new Date(`${iso}T00:00:00Z`));
  const g = (type: string) => parseInt(p.find((x) => x.type === type)?.value ?? "0", 10);
  return { day: g("day"), month: g("month"), year: g("year") };
}

/** أيّام الشهر الهجريّ كلّها (YYYY-MM-DD) الذي يقع فيه اليوم المُعطى — ٢٩ أو ٣٠ يوماً. */
export function hijriMonthDays(iso: string): string[] {
  const { day, month } = hijriParts(iso);
  const first = addDays(iso, 1 - day);
  const days: string[] = [];
  for (let d = first; hijriParts(d).month === month; d = addDays(d, 1)) days.push(d);
  return days;
}

/** يومُ حلقة: الأحد → الخميس. */
export const isCircleDay = (iso: string): boolean => new Date(`${iso}T00:00:00Z`).getUTCDay() <= 4;
