// ترتيب العرض بالتاريخ في الموقع كلّه — القاعدة: الأحدث أوّلاً. كلّ صفحةٍ جديدة تأخذ ترتيبها من هنا.
//   • جدولٌ أعمدته أيّام  ⟵ dayColumns: اليوم بجانب الأسماء ثمّ الأقدم، بلا يومٍ لم يأتِ.
//   • قائمةٌ أو سجلّ       ⟵ newestFirst.
//   • مواعيد قادمة        ⟵ upcomingFirst: الأقرب أوّلاً، وما مضى بعدها والأحدث أوّلاً.
//   • رسمٌ بيانيّ          ⟵ chartOrder، والرسم من اليسار إلى اليمين: فالأحدث في جهة اليمين.
type When = string | Date;
const ms = (x: When): number => new Date(x).getTime();

export const newestFirst = <T>(rows: readonly T[], at: (row: T) => When): T[] => [...rows].sort((a, b) => ms(at(b)) - ms(at(a)));

export const chartOrder = <T>(rows: readonly T[], at: (row: T) => When): T[] => [...rows].sort((a, b) => ms(at(a)) - ms(at(b)));

/** أعمدة الأيّام. `days` أيّام الحلقات (YYYY-MM-DD)؛ فإن لم يكن اليوم منها فأوّل عمودٍ آخرُ يوم حلقة. */
export const dayColumns = (days: readonly string[], today: string): string[] => newestFirst(days.filter((d) => d <= today), (d) => d);

/** `ends`: متى يصير الموعد ماضياً (نهاية الإجازة مثلاً)؛ وإلّا فبدايته. */
export function upcomingFirst<T>(rows: readonly T[], at: (row: T) => When, now: When, ends: (row: T) => When = at): T[] {
  const past = (row: T) => ms(ends(row)) < ms(now);
  return [...chartOrder(rows.filter((r) => !past(r)), at), ...newestFirst(rows.filter(past), at)];
}
