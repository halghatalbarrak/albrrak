// أيّام الحلقة الفعليّة: الأحد → الخميس (الحكم ٣) ناقصاً الإجازات السنويّة المُدخلة. دوالّ نقيّة على أيّام مكّة.
const DAY_MS = 86_400_000;
const ms = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);

/** إجازةٌ شاملةُ الطرفين، YYYY-MM-DD. */
export interface HolidayRange { startsOn: string; endsOn: string }

// اختبارات الخادم تسجّل في «اليوم» الحقيقيّ، وقد يوافق جمعةً؛ فتُعدّ هذه الأيّام أيّامَ حلقةٍ فيها وحدها.
let testDays: ReadonlySet<string> = new Set();
export const setTestClassDays = (days: Iterable<string>): void => { testDays = new Set(days); };

/** أيومُ حلقةٍ هذا (YYYY-MM-DD)؟ لا جمعةَ ولا سبتَ ولا إجازةً مُدخلة. ولا يسري على مُدّكِر: أسبوعه سبعة أيّام. */
export const isClassDay = (day: string, holidays: readonly HolidayRange[] = []): boolean =>
  testDays.has(day) || (new Date(ms(day)).getUTCDay() <= 4 && !holidays.some((h) => h.startsOn <= day && day <= h.endsOn));

const works = (t: number, off: readonly [number, number][]): boolean =>
  new Date(t).getUTCDay() <= 4 && !off.some(([a, b]) => t >= a && t <= b);

/** اليوم الذي يكتمل فيه n يومَ حلقةٍ بعد `from` (from نفسه لا يُحسب). */
export function addCircleDays(from: string, n: number, holidays: readonly HolidayRange[] = []): string {
  const off = holidays.map((h): [number, number] => [ms(h.startsOn), ms(h.endsOn)]);
  let t = ms(from);
  for (let done = 0; done < n;) { t += DAY_MS; if (works(t, off)) done++; }
  return new Date(t).toISOString().slice(0, 10);
}

/** عدد أيّام الحلقة بين يومين، شاملاً الطرفين. */
export function circleDaysBetween(from: string, to: string, holidays: readonly HolidayRange[] = []): number {
  const off = holidays.map((h): [number, number] => [ms(h.startsOn), ms(h.endsOn)]);
  let n = 0;
  for (let t = ms(from); t <= ms(to); t += DAY_MS) if (works(t, off)) n++;
  return n;
}
