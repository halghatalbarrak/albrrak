"use client";

import { useDataText } from "@/i18n/useDataText";
import { BadgeIcon } from "@/components/BadgeIcon";
import { JourneyMap } from "@/components/journey/JourneyMap";
import { KhatmCard } from "@/components/Khatm";
import { Card, Stat, ui, sp } from "@/components/ui";
import { arNum } from "@/lib/format";
import { useT } from "@/i18n/useT";
import type { JourneyView } from "@/server/gamification/journey";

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
              <span key={b.code} style={{ margin: `0 ${sp(1)}`, fontSize: ui.text.lg }}><BadgeIcon badge={b} size={64} alt="" /> {td(b.nameAr)}</span>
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

      <h2 style={sectionTitle}>{t("roadmapTitle")}</h2>
      <JourneyMap studentId={studentId} />
      {data.roadmaps.filter((rm) => rm.programKey === "WEEKLY").map((rm) => (
        <p key={rm.programKey} style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t(`program${rm.programKey}`)}: {td(rm.stations[0]!.label)}</p>
      ))}

      {/* الأوسمة */}
      <h2 style={sectionTitle}>{t("badgesEarned")}</h2>
      {data.badges.earned.length === 0 ? <p style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{t("noBadgesYet")}</p> : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: sp(3) }}>
          {data.badges.earned.map((b) => (
            <div key={b.code} style={{ width: 92, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: sp(1) }}>
              <BadgeIcon badge={b} size={64} alt={td(b.nameAr)} />
              <div style={{ fontWeight: 700, fontSize: ui.text.xs }}>{td(b.nameAr)}</div>
            </div>
          ))}
        </div>
      )}

      <h2 style={sectionTitle}>{t("badgesUpcoming")}</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: sp(3) }}>
        {data.badges.upcoming.map((b) => (
          <div key={b.code} style={{ width: 150, textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: sp(1) }}>
            <BadgeIcon badge={b} size={80} dim alt={td(b.nameAr)} />
            <strong style={{ fontSize: ui.text.xs }}>{td(b.nameAr)}</strong>
            <div style={{ color: ui.color.muted, fontSize: ui.text.xs }}>{td(b.descAr)}</div>
          </div>
        ))}
      </div>
    </>
  );
}
