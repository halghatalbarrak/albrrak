"use client";

import { BadgeIcon } from "@/components/BadgeIcon";
import { badgeAsset } from "@/lib/brand-assets";
import { useDataText } from "@/i18n/useDataText";
import { useState, type ReactNode } from "react";
import { useOpenedInView } from "@/lib/useListPlace";

import { arNum } from "@/lib/format";
import { useT } from "@/i18n/useT";
import css from "./hafiz.module.css";

// أجزاء شاشة الحافظ المشتركة بين يوم الحفظ وورد التثبيت. عرضٌ فقط، بلا منطق.

/** حلقة تقدّمٍ: نقطةٌ ذهبيّةٌ في البداية ثمّ قوسٌ بقدر ما تمّ. */
export function Ring({ value, total, size, stroke, children }: { value: number; total: number; size?: number; stroke: number; children: ReactNode }) {
  const r = 50 - stroke / 2;
  const length = 2 * Math.PI * r;
  const part = total > 0 ? Math.min(1, value / total) : 0;
  return (
    <span className={css.ring} style={{ width: size ?? "100%", height: size ?? "100%" }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx={50} cy={50} r={r} fill="none" stroke="var(--hero-line)" strokeWidth={stroke} />
        <circle cx={50} cy={50} r={r} fill="none" stroke="var(--hero-gold)" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${Math.max(0.01, part * length)} ${length}`} transform="rotate(-90 50 50)" />
      </svg>
      {children}
    </span>
  );
}

const Icon = ({ d, size = 20, className }: { d: string; size?: number; className?: string }) => (
  <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
export const BackIcon = () => <Icon d="M9 5l7 7-7 7" size={22} />;

/** حالة الاتصال في رأس الشاشة. */
export function OnlineState({ online }: { online: boolean }) {
  const t = useT("muddakir");
  return <span className={css.online} role="status"><span className={`${css.dot}${online ? ` ${css.dotOn}` : ""}`} />{online ? t("online") : t("offlineSaved")}</span>;
}

export interface Gami { streakCurrent: number; badgeCount: number; latestBadge: { nameAr: string; emoji: string | null; kind?: string } | null }

/** البطاقة الخضراء: «ورد اليوم» وحلقة الخطوات، ثمّ الأيّام المتتالية والأوسمة و«رحلتي». */
export function Hero({ title, lines, done, total, note, gami }: { title: string; lines: string[]; done: number; total: number; note?: string | null; gami?: Gami | null }) {
  const td = useDataText();
  const t = useT("muddakir");
  return (
    <section className={css.hero} data-testid="hafiz-hero">
      <div className={css.heroTop}>
        <Ring value={done} total={total} size={80} stroke={11}>
          <span className={css.ringText} role="img" aria-label={`${arNum(done)} ${t("loadWord")} ${arNum(total)}`}>{arNum(done)}/{arNum(total)}</span>
        </Ring>
        <div style={{ minWidth: 0 }}>
          <h2 className={css.heroTitle}>{title}</h2>
          {lines.map((l) => <p key={l} className={css.heroLine}>{l}</p>)}
        </div>
      </div>
      {note && <p className={css.heroNote}>{note}</p>}
      {gami && (
        <a href="/me/journey" className={css.journey}>
          <span>
            {t("streakDays")}: <b>{arNum(gami.streakCurrent)}</b> · {t("badgesWord")}: <b>{arNum(gami.badgeCount)}</b>
            {gami.latestBadge && <> · {badgeAsset(gami.latestBadge.kind) && <BadgeIcon badge={gami.latestBadge} size={28} alt="" />} {td(gami.latestBadge.nameAr)}</>}
          </span>
          <span className={css.journeyGo}>{t("journeyGo")} ›</span>
        </a>
      )}
    </section>
  );
}

export interface StepItem { key: string; title: string; sub: string; done: boolean; body: ReactNode }

/**
 * خطواتٌ مرقّمة: الحاليّة (أولى ما لم يتمّ) مفتوحةٌ وحدها، ويُفتح غيرها بالضغط. وما أُغلق يبقى
 * مركّباً مخفيّاً، كي لا يضيع تسميعٌ جارٍ. وإذا تمّت الحاليّة فُتحت التالية.
 */
export function Steps({ items, finished }: { items: StepItem[]; finished: boolean }) {
  const current = finished ? null : items.find((s) => !s.done)?.key ?? null;
  const [picked, setPicked] = useState<{ key: string | null; during: string | null } | null>(null);
  const open = picked && picked.during === current ? picked.key : current;
  const opened = useOpenedInView<HTMLLIElement>(picked?.key ?? null);
  return (
    <ol className={css.steps}>
      {items.map((s, i) => {
        const isOpen = s.key === open;
        return (
          <li key={s.key} ref={isOpen ? opened : undefined} className={`${css.step}${s.key === current ? ` ${css.current}` : ""}`} data-testid={`step-${s.key}`} aria-current={s.key === current ? "step" : undefined}>
            <button type="button" className={css.stepHead} aria-expanded={isOpen} onClick={() => setPicked({ key: isOpen ? null : s.key, during: current })}>
              <span className={`${css.num}${s.done ? ` ${css.doneNum}` : ""}`}>{s.done ? <Icon d="M5 12.5l4.5 4.5L19 7.5" /> : arNum(i + 1)}</span>
              <span className={css.stepText}><h3>{s.title}</h3><span className={css.sub}>{s.sub}</span></span>
              <Icon d="M15 5l-7 7 7 7" className={`${css.chev}${isOpen ? ` ${css.chevOpen}` : ""}`} />
            </button>
            <div className={css.body} hidden={!isOpen}>{s.body}</div>
          </li>
        );
      })}
    </ol>
  );
}

/** الآية الرابطة (§٤٫١): ذيلٌ للحصّة، لا وجهٌ ولا عدّادٌ مستقلّ. */
export function LinkingAyah({ text }: { text: string }) {
  const t = useT("muddakir");
  return <p className={css.strip}><strong>{t("linkingAyah")}: {text}</strong><br />{t("linkingAyahDo")}</p>;
}
