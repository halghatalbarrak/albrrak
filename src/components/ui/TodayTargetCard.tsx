import { useFormat } from "@/i18n/useFormat";
import { useT } from "@/i18n/useT";

import { MushafButton } from "@/components/mushaf/MushafButton";
import { ui, sp } from "./tokens";
import { Badge } from "./Badge";

// عرض «وجهة اليوم» (م٤): المهامّ الثلاث محسوبةً بحدودها (سورة:آية). مكوّنٌ مشترَكٌ بين لوحة
// الجلسة (المعلّم) وصفحة الطالب — عرضٌ فقط، لا يسجّل. المصطلحات: احفظ · رسّخ · راجِع.

export interface TTBound { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number }
export interface TTNewHifz { kind: "NEW" | "REPEAT" | "COMPLETED" | "NO_TRACK" | "HELD"; bound?: TTBound; awaitingApproval?: boolean }
export interface TTData {
  status: "ACTIVE" | "NOT_MARAQI" | "INACTIVE";
  newHifz: TTNewHifz | null;
  tarseekh: TTBound[];
  murajaah: { dayNo: number | null; totalStock: number; todaySlice: TTBound[] } | null;
}

const useBound = () => {
  const { formatAyah } = useFormat();
  return (b: TTBound) => formatAyah(b.fromSurah, b.fromAyah, b.toSurah, b.toAyah);
};

const chip: React.CSSProperties = { display: "inline-block", padding: "2px 8px", borderRadius: ui.radius.full, border: `1px solid ${ui.color.goldLine}`, background: ui.color.surface, fontSize: ui.text.xs, margin: "2px" };
const line: React.CSSProperties = { display: "flex", gap: sp(2), alignItems: "baseline", flexWrap: "wrap", marginBottom: sp(2) };

function Chips({ items }: { items: TTBound[] }) {
  const bound = useBound();
  return <span>{items.map((b, i) => <span key={i} style={chip}>{bound(b)}</span>)}</span>;
}

/** بطاقةُ «وجهة اليوم» — تُعرض داخل حاوٍ (Card) خارجيّ. forStudent يبدّل نبرة الرسائل. */
export function TodayTargetView({ t, forStudent = false }: { t: TTData; forStudent?: boolean }) {
  const { counted } = useFormat();
  const bound = useBound();
  const tMaraqi = useT("maraqi");
  if (t.status !== "ACTIVE") return <p style={{ margin: 0, color: ui.color.muted, fontSize: ui.text.xs }}>{tMaraqi("noTargetToday")}</p>;

  return (
    <div style={{ fontSize: ui.text.xs }}>
      {/* ١) الحفظ الجديد */}
      <div style={line}>
        <Badge tone="primary">{tMaraqi("memorize")}</Badge>
        {t.newHifz?.kind === "NEW" && t.newHifz.bound && <strong style={{ color: ui.color.text }}>{bound(t.newHifz.bound)}</strong>}
        {t.newHifz?.kind === "REPEAT" && t.newHifz.bound && <span style={{ color: ui.color.danger }}>{tMaraqi("repeatYesterdayPrefix")}<strong>{bound(t.newHifz.bound)}</strong></span>}
        {t.newHifz?.kind === "COMPLETED" && <span style={{ color: ui.color.success }}>{tMaraqi(forStudent ? "trackCompletedStudent" : "trackCompletedTeacher")}</span>}
        {t.newHifz?.kind === "HELD" && <strong data-testid="hasad-hold" style={{ color: ui.color.text }}>{tMaraqi(t.newHifz.awaitingApproval ? "heldAwaiting" : "heldForHasad")}</strong>}
        {t.newHifz?.kind === "NO_TRACK" && <span style={{ color: ui.color.muted }}>{tMaraqi("noTrackYet")}</span>}
        {forStudent && t.newHifz?.bound && <MushafButton ranges={[t.newHifz.bound]} studentId="me" />}
      </div>

      {/* ٢) الترسيخ */}
      <div style={line}>
        <Badge tone="bronze">{tMaraqi("consolidate")}</Badge>
        {t.tarseekh.length === 0 ? <span style={{ color: ui.color.muted }}>{tMaraqi("noConsolidationYet")}</span>
          : <span><span style={{ color: ui.color.muted }}>{tMaraqi("lastUnitsPrefix")}{counted(t.tarseekh.length, "unit")}{": "}</span><Chips items={t.tarseekh} /></span>}
        {forStudent && t.tarseekh.length > 0 && <MushafButton ranges={t.tarseekh} studentId="me" />}
      </div>

      {/* ٣) المراجعة */}
      <div style={{ ...line, marginBottom: 0 }}>
        <Badge tone="bronze">{tMaraqi("review")}</Badge>
        {!t.murajaah || t.murajaah.todaySlice.length === 0
          ? <span style={{ color: ui.color.muted }}>{t.murajaah?.dayNo == null ? tMaraqi("noReviewTodayHoliday") : tMaraqi("noConsolidatedForReview")}</span>
          : <span><span style={{ color: ui.color.muted }}>{tMaraqi("todaySharePrefix")}</span><Chips items={t.murajaah.todaySlice} /></span>}
        {forStudent && !!t.murajaah?.todaySlice.length && <MushafButton ranges={t.murajaah.todaySlice} studentId="me" />}
      </div>
    </div>
  );
}
