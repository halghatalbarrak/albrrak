"use client";

import { useDataText } from "@/i18n/useDataText";
import { KhatmCard } from "@/components/Khatm";
import { Card, Stat, BadgeMedallion, ui, sp } from "@/components/ui";
import { arNum } from "@/lib/format";
import { useT } from "@/i18n/useT";
import type { JourneyView } from "@/server/gamification/journey";
import type { Station } from "@/server/gamification/roadmap";

const sectionTitle: React.CSSProperties = { fontSize: ui.text.base, fontWeight: 700, margin: `${sp(5)} 0 ${sp(2)}` };

/** شاشة التلعيب المعتمدة: المرحلة وما أُنجز وما بقي. يراها الطالب في «رحلتي»، والإدارة في «التلعيب». عرضٌ فقط. */
export function Journey({ data, studentId }: { data: JourneyView; studentId: string }) {
  const td = useDataText();
  const t = useT("gamification");
  return (
    <>
      <KhatmCard studentId={studentId} />
      {/* لحظة الاحتفاء بوسامٍ جديد */}
      {data.justAwarded.length > 0 && (
        <Card style={{ padding: sp(3), marginBottom: sp(3), border: `2px solid ${ui.color.bronze}`, textAlign: "center", background: `color-mix(in srgb, ${ui.color.bronze} 10%, transparent)` }}>
          <div style={{ fontSize: ui.text.lg, fontWeight: 700, color: ui.color.bronze }}>{t("badgeJustAwarded")}</div>
          <div style={{ marginTop: sp(1) }}>
            {data.badges.earned.filter((b) => data.justAwarded.includes(b.code)).map((b) => (
              <span key={b.code} style={{ margin: `0 ${sp(1)}`, fontSize: ui.text.lg }}>{b.emoji ?? "🏅"} {td(b.nameAr)}</span>
            ))}
          </div>
        </Card>
      )}

      {/* رسائل التحفيز */}
      {data.motivations.map((m) => (
        <Card key={m.type} style={{ padding: sp(3), marginBottom: sp(2), fontSize: ui.text.base, fontWeight: 600 }}>{m.text}</Card>
      ))}

      {/* السلسلة والنقاط */}
      <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap", marginTop: sp(2) }}>
        <Stat label={`🔥 ${t("streakCurrent")}`} value={`${arNum(data.streak.current)} ${t("dayWord")}`} />
        <Stat label={t("streakLongest")} value={`${arNum(data.streak.longest)} ${t("dayWord")}`} />
        <Stat label={t("balanceLabel")} value={arNum(data.points.balance)} />
        <Stat label={t("weekPointsLabel")} value={arNum(data.points.week)} />
      </div>
      {data.points.last && (
        <p style={{ color: ui.color.muted, fontSize: ui.text.xs, marginTop: sp(1) }}>
          {t("lastEarnedLabel")}: {td(data.points.last.itemName)} ({arNum(data.points.last.amount)})
        </p>
      )}

      {/* خرائط البرامج */}
      {data.roadmaps.map((rm) => (
        <div key={rm.programKey}>
          <h2 style={sectionTitle}>{t("roadmapTitle")} — {t(`program${rm.programKey}`)}</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: sp(2) }}>
            {rm.stations.map((s) => <StationPill key={s.key} s={s} />)}
          </div>
        </div>
      ))}

      {/* الأوسمة */}
      <h2 style={sectionTitle}>{t("badgesEarned")}</h2>
      {data.badges.earned.length === 0 ? <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t("noBadgesYet")}</p> : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: sp(3) }}>
          {data.badges.earned.map((b) => (
            <div key={b.code} style={{ width: 92, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: sp(1) }}>
              <BadgeMedallion emoji={b.emoji} category={b.category} size={72} />
              <div style={{ fontWeight: 700, fontSize: ui.text.xs }}>{td(b.nameAr)}</div>
            </div>
          ))}
        </div>
      )}

      <h2 style={sectionTitle}>{t("badgesUpcoming")}</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: sp(3) }}>
        {data.badges.upcoming.map((b) => (
          <div key={b.code} style={{ width: 150, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: sp(1) }}>
            <BadgeMedallion emoji={b.emoji} category={b.category} size={60} dim />
            <strong style={{ fontSize: ui.text.xs }}>{td(b.nameAr)}</strong>
            <div style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{td(b.descAr)}</div>
          </div>
        ))}
      </div>
    </>
  );
}

function StationPill({ s }: { s: Station }) {
  const td = useDataText();
  const t = useT("gamification");
  // الهوية: المُنجَزة بنفسجيّة (نصّ أبيض)، الحاليّة ذهبيّة (نصّ داكنٌ لحفظ AA)، المقفلة هادئة.
  const bg = s.state === "DONE" ? ui.color.primary : s.state === "CURRENT" ? ui.color.bronze : ui.color.soft;
  const fg = s.state === "DONE" ? ui.color.onPrimary : s.state === "CURRENT" ? ui.color.onBronze : ui.color.muted;
  const icon = s.state === "DONE" ? "✓" : s.state === "LOCKED" ? "🔒" : "●";
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, minWidth: 84 }}>
      <div style={{ background: bg, color: fg, borderRadius: ui.radius.md, padding: `${sp(1.5)} ${sp(2)}`, fontSize: ui.text.xs, fontWeight: 700, textAlign: "center", width: "100%", boxShadow: s.state === "CURRENT" ? `0 0 0 3px color-mix(in srgb, ${ui.color.bronze} 30%, transparent)` : undefined }}>
        <span style={{ marginInlineEnd: 4 }}>{icon}</span>{td(s.label)}
      </div>
      {s.state === "CURRENT" && s.progress && (
        <div style={{ width: "100%" }}>
          <div style={{ height: 6, background: ui.color.soft, borderRadius: 999, overflow: "hidden" }}>
            <div style={{ width: `${s.progress.total ? Math.round((s.progress.done / s.progress.total) * 100) : 0}%`, height: "100%", background: ui.color.primary }} />
          </div>
          <div style={{ fontSize: ui.text.xs, color: ui.color.muted, textAlign: "center" }}>{arNum(s.progress.done)} {t("progressOf")} {arNum(s.progress.total)}</div>
        </div>
      )}
    </div>
  );
}
