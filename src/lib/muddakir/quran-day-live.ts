// التوزيع الحيّ في «اليوم القرآنيّ»: من يذهب إلى أيّ مسمّعٍ الآن. نقيّ.

/** المقطع عند المسمّع: جزءان على الأكثر. */
export const SEGMENT_JUZ = 2;

/** المقطع التالي: أوّل جزأين بقي فيهما ما لم ينتهِ. */
export const nextSegment = (openJuzs: readonly number[]): number[] => [...new Set(openJuzs)].slice(0, SEGMENT_JUZ);

export interface Waiting {
  id: string;
  /** المسمّعون الذين مرّ عليهم، مرّةً لكلّ مرور. */
  visited: readonly string[];
  /** مسمّعٌ أرسله إليه المدير: يُنتظر وحده، ويتقدّم غيره. */
  pinnedTo: string | null;
  /** بدء انتظاره بالميلّي ثانية: وصوله، أو نهاية مقطعه السابق. */
  since: number;
}

const times = (w: Waiting, l: string) => w.visited.filter((x) => x === l).length;

/** لا يعود إلى مسمّعٍ حتّى يمرّ على كلّ الحاضرين (المشغول منهم أيضاً: يُنتظر). */
export const mayVisit = (w: Waiting, listener: string, present: readonly string[]): boolean =>
  w.pinnedTo ? w.pinnedTo === listener : times(w, listener) === Math.min(...present.map((l) => times(w, l)));

/**
 * يملأ أكبر عددٍ من المسمّعين الفارغين. الأولويّة: من أرسله المدير، ثمّ الأقلّ مروراً (فيُدرَك المتأخّر)،
 * ثمّ الأقدم انتظاراً. `free` بترتيب التفضيل. ومن نال مكاناً لا يفقده لمن دونه، وإنّما قد يُبدَّل مسمّعه.
 */
export function distribute(waiting: readonly Waiting[], free: readonly string[], present: readonly string[]): { student: string; listener: string }[] {
  const order = [...waiting].sort((a, b) => Number(!!b.pinnedTo) - Number(!!a.pinnedTo) || a.visited.length - b.visited.length || a.since - b.since || (a.id < b.id ? -1 : 1));
  const holder = new Map<string, Waiting>();
  const place = (w: Waiting, tried: Set<string>): boolean => {
    // لوحةٌ خالية أوّلاً، فلا يُبدَّل مكان أحدٍ إلّا لضرورة.
    const open = free.find((l) => !holder.has(l) && !tried.has(l) && mayVisit(w, l, present));
    if (open) { holder.set(open, w); return true; }
    for (const l of free) {
      if (tried.has(l) || !mayVisit(w, l, present)) continue;
      tried.add(l);
      if (place(holder.get(l)!, tried)) { holder.set(l, w); return true; }
    }
    return false;
  };
  for (const w of order) place(w, new Set());
  return free.flatMap((l) => (holder.has(l) ? [{ student: holder.get(l)!.id, listener: l }] : []));
}
