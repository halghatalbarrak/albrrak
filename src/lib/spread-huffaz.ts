export interface Spread { studentId: string; supervisorId: string }

/** يوزّع من لا مشرف له على الأقلّ حِملاً، دون تجاوز السقف، ولا يُسند أحدٌ إلى نفسه. من لا مكان له لا يظهر في الناتج. */
export function spreadHuffaz(waiting: readonly { studentId: string; userId: string }[], supervisors: readonly { id: string; load: number; max: number }[]): Spread[] {
  const load = new Map(supervisors.map((s) => [s.id, s.load]));
  return waiting.flatMap(({ studentId, userId }) => {
    const to = supervisors.filter((s) => s.id !== userId && load.get(s.id)! < s.max).sort((a, b) => load.get(a.id)! - load.get(b.id)!)[0];
    if (!to) return [];
    load.set(to.id, load.get(to.id)! + 1);
    return [{ studentId, supervisorId: to.id }];
  });
}
