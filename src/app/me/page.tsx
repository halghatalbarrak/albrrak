"use client";

import { useDataText } from "@/i18n/useDataText";
import { fill } from "@/lib/ui-format";
import { useEffect, useState } from "react";
import { BaydarLink } from "@/components/baydar/BaydarLink";
import { PointsLink } from "@/components/points/PointsLink";
import { KhatmCard } from "@/components/Khatm";
import { StudentRecord } from "@/components/StudentRecord";
import type { KhatmResult } from "@/server/estimate-khatm";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { useT } from "@/i18n/useT";
import { hasStudentPage } from "@/lib/home-for";
import { signOut } from "@/lib/sign-out";
import { SimpleScreenLink } from "@/components/kid/SimpleScreenLink";
import { MushafButton } from "@/components/mushaf/MushafButton";
import { AppShell, Button, Card, Stat, Badge, Skeleton, TodayTargetView, type TTData, ui, sp } from "@/components/ui";
import { arNum } from "@/lib/format";
import { useFormat } from "@/i18n/useFormat";
import { CodeSection } from "./CodeSection";

interface MyPage { userId: string; name: string; roles: string[]; isMuddakirHafiz?: boolean; student: { id: string; state: string } | null }
interface MySession {
  hasStudent: boolean; program: string | null; state: string | null; started: boolean;
  positionLabel: string | null; raasikhCount: number | null;
  today: { mustRepeat: boolean; repeatRange: string | null; tarseekhCount: number; khums: number } | null;
  weekly: { done: number; required: number; percent: number; complete: boolean } | null;
  suggestions: { memorize: string; review: string } | null;
  target: TTData | null;
}
interface Forecast { hasPace: boolean; pacePerDay: number | null; hizbDoneDate: string | null; khatm: KhatmResult; note: string }
interface LedgerRow { id: string; itemName: string; amount: number; grantedByName: string | null; note: string | null; createdAt: string }
interface Ledger { balance: number; transactions: LedgerRow[] }

const STATE_KEY: Record<string, string> = {
  APPLIED: "enrPending", PENDING_ACCEPTANCE: "enrAwaiting", WAITLISTED: "enrWaitlist",
  AWAITING_READING_TEST: "enrReadingTest", IN_QAIDAH: "primer", AWAITING_PACE_TEST: "enrPaceTest",
  PACE_RETEST_SCHEDULED: "enrRetest", IN_MARAQI: "maraqi", COMPLETED: "enrCompleted", GRADUATED: "enrGraduated", WITHDRAWN: "enrWithdrawn",
};

const centered: React.CSSProperties = {
  minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center",
  background: ui.color.bg, fontFamily: ui.font, color: ui.color.text,
};

export default function MePage() {
  const td = useDataText();
  const tp = useT("pages");
  const { hijri } = useFormat();
  const tm = useT("me");
  const [me, setMe] = useState<MyPage | null>(null);
  const [sess, setSess] = useState<MySession | null>(null);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [balance, setBalance] = useState<Ledger | null>(null);
  const [hasChildren, setHasChildren] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const { data: { session } } = await supabaseBrowser().auth.getSession();
        if (!session) { window.location.href = "/login"; return; }
        const auth = { authorization: `Bearer ${session.access_token}` };
        const res = await fetch("/api/me", { headers: auth });
        if (!res.ok) { setErr(tp("myPageFailed")); return; }
        const meData = (await res.json()) as MyPage;
        // بلا سجلّ طالبٍ لا «صفحتي»: يُفتح ما يخصّ دوره.
        if (!hasStudentPage(meData)) { window.location.replace("/"); return; }
        setMe(meData);
        const sres = await fetch("/api/me/session", { headers: auth });
        if (sres.ok) setSess((await sres.json()) as MySession);
        const fres = await fetch("/api/me/forecast", { headers: auth });
        if (fres.ok) setForecast((await fres.json()) as Forecast);
        const bres = await fetch("/api/me/balance", { headers: auth });
        if (bres.ok) setBalance((await bres.json()) as Ledger | null);
        if (meData.roles.includes("GUARDIAN")) {
          const gres = await fetch("/api/me/guarded", { headers: auth });
          if (gres.ok) setHasChildren(!!((await gres.json()) as { students?: unknown[] }).students?.length);
        }
      } catch {
        setErr(tp("serverUnreachable"));
      }
    })();
  }, [tp]);

  if (err) return <main style={centered}>{err}</main>;
  if (!me) return <main style={centered}>{tm("loading")}</main>;

  return (
    <AppShell roles={me.roles} isHafiz={me.isMuddakirHafiz} userName={me.name} activeHref="/me"
      title={fill(tp("hello"), { p0: me.name })} crumbs={[{ label: tp("home"), href: "/" }, { label: tp("learning") }, { label: tp("myPage") }]}>

      {me.student && <KhatmCard studentId="me" />}

      {me.student && <PointsLink />}
      {me.student && <BaydarLink />}
      <CodeSection hasOwnStudent={me.student != null} />

      {me.student && (
        <a href="/me/journey" style={{ textDecoration: "none" }}>
          <Card style={{ marginBottom: sp(6), borderInlineStart: `4px solid ${ui.color.bronze}`, cursor: "pointer" }}>
            <div style={{ fontWeight: 700, color: ui.color.text }}>{tm("journeyBadges")}</div>
            <p style={{ margin: `${sp(1)} 0 0`, color: ui.color.muted }}>{tm("journeyDesc")}</p>
          </Card>
        </a>
      )}

      {hasChildren && (
        <a href="/bidder" style={{ textDecoration: "none" }}>
          <Card style={{ marginBottom: sp(6), borderInlineStart: `4px solid ${ui.color.bronze}`, cursor: "pointer" }}>
            <div style={{ fontWeight: 700, color: ui.color.text }}>{tm("childrenBaydar")}</div>
            <p style={{ margin: `${sp(1)} 0 0`, color: ui.color.muted }}>{tm("childrenBaydarDesc")}</p>
          </Card>
        </a>
      )}

      {balance && (
        <section style={{ marginBottom: sp(6) }}>
          <div style={{ marginBottom: sp(3) }}>
            <Stat label={tp("myPoints")} value={arNum(balance.balance)} tone="bronze" hint={tp("yourBalance")} />
          </div>
          {balance.transactions.length > 0 && (
            <Card>
              <div style={{ fontSize: ui.text.xs, fontWeight: 600, color: ui.color.muted, marginBottom: sp(2) }}>{tm("recentActivity")}</div>
              <div style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
                {balance.transactions.slice(0, 5).map((t) => (
                  <div key={t.id} style={{ display: "flex", justifyContent: "space-between", gap: sp(2), alignItems: "center" }}>
                    <span>{td(t.itemName)}{t.note ? <span style={{ color: ui.color.muted }}> — {td(t.note)}</span> : null}</span>
                    <Badge tone={t.amount >= 0 ? "success" : "danger"}>{t.amount >= 0 ? "+" : "−"}{arNum(Math.abs(t.amount))}</Badge>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </section>
      )}

      {me.student && <SimpleScreenLink />}

      {!sess ? (
        <div style={{ display: "flex", flexDirection: "column", gap: sp(4) }}>
          <Skeleton height={72} /><Skeleton height={110} />
        </div>
      ) : !sess.hasStudent ? (
        <Card style={{ maxWidth: 520 }}><p style={{ margin: 0 }}>{tm("noStudentRecord")}</p></Card>
      ) : sess.program !== "MARAQI" ? (
        <>
          {/* قاعدة مدنية أو لم يبدأ مراقي */}
          <Card style={{ marginBottom: sp(6), maxWidth: 640 }}>
            <div style={{ fontSize: ui.text.xs, fontWeight: 600, color: ui.color.muted, marginBottom: 2 }}>{tm("yourStatus")}</div>
            <div style={{ fontSize: ui.text.lg, fontWeight: 700 }}>{tp(STATE_KEY[sess.state ?? ""] ?? sess.state ?? "")}</div>
            {sess.positionLabel && <p style={{ color: ui.color.muted, margin: `${sp(2)} 0 0` }}>{tp("yourPositionColon")}{" "}{td(sess.positionLabel)}</p>}
          </Card>
          {sess.program === "QAIDAH_MADANIYYAH" && (
            <a href="/programs/civil-base" style={{ textDecoration: "none" }}><Button variant="bronze">{tm("openCivilBaseLadder")}</Button></a>
          )}
          {sess.program !== "QAIDAH_MADANIYYAH" && <MushafButton studentId="me" />}
        </>
      ) : (
        <>
          {/* لوحة مراقي: موضعه · رسوخه · اليوم · الدورة + اقتراحات */}
          {sess.target && (
            <Card style={{ marginBottom: sp(6), borderInlineStart: `4px solid ${ui.color.goldLine}` }}>
              <div style={{ fontSize: ui.text.base, fontWeight: 700, color: ui.color.primary, marginBottom: sp(3) }}>{tm("todayTask")}</div>
              <TodayTargetView t={sess.target} forStudent />
            </Card>
          )}

          <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: sp(4), marginBottom: sp(6) }}>
            <Stat label={tp("yourPosition")} value={td(sess.positionLabel ?? "—")} hint={tp("memorizingNow")} />
            <Stat label={tp("consolidated")} value={sess.raasikhCount != null ? fill(tp("passagesN"), { p0: sess.raasikhCount }) : "—"} tone="bronze" hint={tp("firmlyKept")} />
            {sess.today && <Stat label={tp("dueToday")} value={fill(tp("todayLoad"), { p0: sess.today.tarseekhCount, p1: sess.today.khums })} tone="primary" />}
            {sess.weekly && <Stat label={tp("reviewCycle")} value={`${sess.weekly.percent}%`} tone={sess.weekly.complete ? "success" : "primary"} hint={fill(tp("doneOf"), { p0: sess.weekly.done, p1: sess.weekly.required })} />}
          </section>

          {forecast?.hasPace && (
            <Card style={{ marginBottom: sp(6), borderInlineStart: `4px solid ${ui.color.bronze}` }}>
              <div style={{ fontSize: ui.text.xs, fontWeight: 600, color: ui.color.muted, marginBottom: sp(2) }}>{tm("estimateHint")}</div>
              <div style={{ fontSize: ui.text.base }}>
                {tp("atPace")}{arNum(forecast.pacePerDay ?? 0)}{" "}{tp("ayahsPerDay")}
                {forecast.hizbDoneDate && <>{tm("finishBetween")}<strong>{hijri(forecast.hizbDoneDate)}</strong>{tm("semicolon")}</>}
              </div>
            </Card>
          )}

          {sess.today?.mustRepeat && sess.today.repeatRange && (
            <Card style={{ marginBottom: sp(6), background: "var(--color-warn-bg)" }}>
              {tm("repeatWarnPrefix")}<strong>{sess.today.repeatRange}</strong>{tm("repeatWarnSuffix")}
            </Card>
          )}

          <div style={{ display: "flex", gap: sp(2), flexWrap: "wrap" }}>
            <a href="/me/weakness" style={{ textDecoration: "none" }}><Button variant="bronze">{tm("needReview")}</Button></a>
            <a href="/programs/maraqi" style={{ textDecoration: "none" }}><Button variant="ghost">{tm("openMaraqiLadder")}</Button></a>
          </div>
        </>
      )}

      {me.student && !me.isMuddakirHafiz && <Card style={{ marginTop: sp(6) }}><StudentRecord src="/api/me/record" /></Card>}

      <div style={{ marginTop: sp(8) }}>
        <Button variant="ghost" onClick={() => void signOut()}>{tm("logout")}</Button>
      </div>
    </AppShell>
  );
}
