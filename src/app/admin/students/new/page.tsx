"use client";

import { useDataText } from "@/i18n/useDataText";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import type { AccountLink, NewStudentForm, NewStudentResult } from "@/server/new-student";
import { AppShell, Skeleton } from "@/components/ui";
import { useLocale, useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { makkahDayDate } from "@/lib/makkah-day";
import { fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";
import { AyahSelect, maxAyah, SurahSelect } from "@/app/admin/unified/_SurahAyahSelect";
import s from "./new.module.css";

/** قيمة قائمة «نوع الهوية» التي لا رقم معها (تطابق NO_ID في الخادم). */
const NO_ID = "بلا هوية";
const PROGRAM_KEYS: Record<string, string> = { MARAQI: "maraqi", QAIDAH_MADANIYYAH: "civilBase", MUDDAKIR: "grpMuddakir", WEEKLY: "weekly" };

const EMPTY = {
  nameAsInId: "", idType: "", nationalId: "", nationalityId: "", gender: "MALE", birthDate: "", familyStatus: "", schoolStageId: "", studentPhone: "",
  guardianName: "", guardianPhone: "", circleId: "", entityType: "", programId: "", currentLessonId: "", muddakirTrack: "2",
  reachedSurah: 114, reachedAyah: 1,
};
type Values = typeof EMPTY;

const first = <T,>(list: readonly T[] | undefined): T | undefined => list?.[0];

function defaults(form: NewStudentForm, circle: string | null): Values {
  return {
    ...EMPTY,
    idType: first(form.profile?.idType) ?? "",
    familyStatus: first(form.profile?.familyStatus) ?? "",
    entityType: first(form.profile?.entityType) ?? "",
    nationalityId: first(form.nationalities)?.id ?? "",
    circleId: form.circles.find((c) => c.id === circle)?.id ?? (form.circles.length === 1 ? form.circles[0].id : ""),
    programId: (form.programs.find((p) => p.key === "MARAQI") ?? first(form.programs))?.id ?? "",
    currentLessonId: first(form.lessons)?.id ?? "",
  };
}

/** العمر بالسنوات من يوم الميلاد إلى اليوم بتوقيت مكة، أو null إن لم يكن التاريخ صحيحاً. */
function ageOf(birth: string, today: string): number | null {
  if (!/^(19|20)\d{2}-\d{2}-\d{2}$/.test(birth) || birth > today) return null;
  return Number(today.slice(0, 4)) - Number(birth.slice(0, 4)) - (today.slice(5) < birth.slice(5) ? 1 : 0);
}

export default function NewStudentPage() {
  const td = useDataText();
  const { me } = useMe();
  const t = useT("studentNew");
  const tn = useT("nav");
  const locale = useLocale();
  const [form, setForm] = useState<NewStudentForm | null>(null);
  const [failed, setFailed] = useState<"auth" | "load" | null>(null);
  const [v, setV] = useState<Values>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<NewStudentResult | null>(null);

  const load = useCallback(async () => {
    setFailed(null);
    const res = await apiFetch("/api/students/new").catch(() => null);
    if (res?.status === 401 || res?.status === 403) { setFailed("auth"); return; }
    if (!res?.ok) { setFailed("load"); return; }
    const f = (await res.json()) as NewStudentForm;
    setForm(f);
    setV(defaults(f, new URLSearchParams(window.location.search).get("circle")));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const today = useMemo(() => makkahDayDate(new Date()), []);
  const age = ageOf(v.birthDate, today);
  const set = <K extends keyof Values>(key: K, value: Values[K]) => setV((p) => ({ ...p, [key]: value }));
  const program = form?.programs.find((p) => p.id === v.programId)?.key;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    const res = await apiFetch("/api/students/new", { method: "POST", body: v }).catch(() => null);
    setSaving(false);
    if (res?.ok) {
      setDone((await res.json()) as NewStudentResult);
      window.scrollTo({ top: 0 });
      return;
    }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(res ? j?.error ?? t("saveFailed") : t("noNetwork"));
  };

  const shell = (children: ReactNode) => (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/admin/students/new" title={t("title")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbStudents"), href: "/admin/students" }, { label: t("title") }]}>
      {children}
    </AppShell>
  );

  if (failed === "auth") return shell(<p>{t("needLogin")}</p>);
  if (failed) return shell(<p className={s.error}>{t("loadFailed")} <button type="button" className={s.btn} onClick={() => void load()}>{t("retry")}</button></p>);
  if (!form) return shell(<Skeleton height={420} />);
  if (!form.circles.length) return shell(<p>{t("noCircles")}</p>);

  if (done) {
    return shell(
      <div className={s.form} data-testid="student-added">
        <section className={s.card}>
          <h2>{t(done.duplicate ? "dupTitle" : "doneTitle")}</h2>
          <p className={s.hint}>{v.nameAsInId}</p>
          <div className={s.acts}>
            <Link className={s.primary} href={`/admin/unified?circle=${v.circleId}&student=${done.studentId}`}>{t("openUnified")}</Link>
            <button type="button" className={s.btn} onClick={() => { setDone(null); setV(defaults(form, v.circleId)); }}>{t("addAnother")}</button>
          </div>
        </section>
        {done.links.map((link) => <LinkCard key={link.who} link={link} />)}
      </div>,
    );
  }

  const input = (key: "nameAsInId" | "nationalId" | "birthDate" | "guardianName", label: string, props: Record<string, unknown> = {}) => (
    <label className={s.f}>{label}<input data-testid={`f-${key}`} value={v[key]} onChange={(e) => set(key, e.target.value)} {...props} /></label>
  );
  const phone = (key: "studentPhone" | "guardianPhone", label: string, required: boolean) => (
    <label className={s.f}>{label}
      <span className={s.phone}><span>+966</span>
        <input data-testid={`f-${key}`} type="tel" inputMode="numeric" autoComplete="off" placeholder="5XXXXXXXX" required={required} value={v[key]} onChange={(e) => set(key, e.target.value)} />
      </span>
    </label>
  );
  const select = (key: keyof Values, label: string, options: { value: string; label: string }[], props: Record<string, unknown> = {}) => (
    <label className={s.f}>{label}
      <select data-testid={`f-${key}`} required value={String(v[key])} onChange={(e) => set(key, e.target.value)} {...props}>
        <option value="" disabled>{t("choose")}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{td(o.label)}</option>)}
      </select>
    </label>
  );
  const plain = (list: string[]) => list.map((x) => ({ value: x, label: x }));
  const named = (list: { id: string; nameAr: string }[]) => list.map((x) => ({ value: x.id, label: x.nameAr }));
  const segment = (key: "gender" | "programId", label: string, options: { value: string; label: string }[]) => (
    <div className={s.f}>{label}
      <div className={s.seg} role="radiogroup" aria-label={label}>
        {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={v[key] === o.value} data-testid={`f-${key}-${o.value}`} onClick={() => set(key, o.value)}>{td(o.label)}</button>)}
      </div>
    </div>
  );
  const noId = v.idType === NO_ID;

  return shell(
    <form className={s.form} onSubmit={(e) => void submit(e)} data-testid="new-student-form">
      <p className={s.tip}>{t("linkHint")}</p>

      <section className={s.card}>
        <h2>{t("sec1")}</h2>
        {input("nameAsInId", t("name"), { required: true, autoComplete: "off" })}
        <div className={s.row}>
          {form.profile && select("idType", t("idType"), plain(form.profile.idType))}
          {input("nationalId", t("idNumber"), { dir: "ltr", inputMode: "numeric", autoComplete: "off", maxLength: 20, required: !!form.profile && !noId, disabled: noId, ...(noId ? { value: "" } : {}) })}
        </div>
        <p className={s.hint}>{t("idHint")}</p>
        <div className={s.row}>
          {select("nationalityId", t("nationality"), named(form.nationalities))}
          {segment("gender", t("gender"), [{ value: "MALE", label: t("male") }, { value: "FEMALE", label: t("female") }])}
        </div>
        <div className={s.row}>
          {input("birthDate", t("birthDate"), { type: "date", required: true, min: "1900-01-01", max: today })}
          <div className={s.f}>{t("age")}<span className={s.age} data-testid="age">{age === null ? "—" : fill(t("years"), { n: num(age, locale) })}</span></div>
        </div>
        <div className={s.row}>
          {form.profile && select("familyStatus", t("familyStatus"), plain(form.profile.familyStatus))}
          {select("schoolStageId", t("schoolStage"), named(form.schoolStages))}
        </div>
        {phone("studentPhone", t("studentPhone"), false)}
        {age !== null && <p className={s.note}>{t(age < 13 ? "under13" : "over13")}</p>}
      </section>

      <section className={s.card}>
        <h2>{t("sec2")}</h2>
        {input("guardianName", t("guardianName"), { autoComplete: "off", required: true })}
        {phone("guardianPhone", t("guardianPhone"), true)}
        <p className={s.hint}>{t("guardianHint")}</p>
      </section>

      <section className={s.card}>
        <h2>{t("sec3")}</h2>
        {select("circleId", t("circle"), form.circles.map((c) => ({ value: c.id, label: `${c.teacher ?? t("noTeacher")} — ${c.nameAr}` })))}
        {form.profile && select("entityType", t("entityType"), plain(form.profile.entityType))}
        {segment("programId", t("program"), form.programs.map((p) => ({ value: p.id, label: PROGRAM_KEYS[p.key] ? tn(PROGRAM_KEYS[p.key]) : p.nameAr })))}
      </section>

      {(program === "MARAQI" || program === "QAIDAH_MADANIYYAH" || program === "MUDDAKIR") && (
        <section className={s.card}>
          <h2>{t("sec4")}</h2>
          {program === "MARAQI" && (
            <div className={s.row}>
              <label className={s.f}>{t("surah")}<SurahSelect value={v.reachedSurah} onChange={(n) => setV((p) => ({ ...p, reachedSurah: n, reachedAyah: Math.min(p.reachedAyah, maxAyah(n)) }))} /></label>
              <label className={s.f}>{t("ayah")}<AyahSelect surah={v.reachedSurah} value={v.reachedAyah} onChange={(n) => set("reachedAyah", n)} /></label>
            </div>
          )}
          {program === "QAIDAH_MADANIYYAH" && select("currentLessonId", t("lesson"), form.lessons.map((l) => ({ value: l.id, label: l.chapterName ? `${td(l.chapterName)} — ${td(l.nameAr)}` : l.nameAr })))}
          {program === "MUDDAKIR" && select("muddakirTrack", t("muddakirTrack"), ["1", "2", "3"].map((x) => ({ value: x, label: t(`track${x}`) })))}
        </section>
      )}

      {error && <p className={s.error} role="alert">{error}</p>}
      <div className={s.acts}>
        <button type="submit" className={s.primary} disabled={saving} data-testid="new-student-submit">{t(saving ? "saving" : "submit")}</button>
        <Link className={s.btn} href={v.circleId ? `/admin/unified?circle=${v.circleId}` : "/admin/unified"}>{t("cancel")}</Link>
      </div>
    </form>,
  );
}

function LinkCard({ link }: { link: AccountLink }) {
  const t = useT("studentNew");
  const [copied, setCopied] = useState(false);
  const message = link.url ? fill(t("message"), { name: link.name, url: link.url }) : "";
  return (
    <section className={s.card} data-testid={`link-${link.who}`}>
      <h3>{t(link.who === "GUARDIAN" ? "linkGuardian" : "linkStudent")}</h3>
      <p className={s.hint}>{link.name} · <bdi dir="ltr">{link.phone}</bdi></p>
      {link.url ? (
        <>
          <p className={s.url}>{link.url}</p>
          <div className={s.acts}>
            <a className={s.primary} target="_blank" rel="noreferrer" href={`https://wa.me/${link.phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`}>{t("whatsapp")}</a>
            <button type="button" className={s.btn} onClick={() => { void navigator.clipboard.writeText(link.url!).then(() => setCopied(true)); }}>{t(copied ? "copied" : "copy")}</button>
          </div>
          <p className={s.hint}>{t("linkOnce")}</p>
        </>
      ) : <p className={s.note}>{t(link.state === "HAS_ACCOUNT" ? "hasAccount" : "linkFailed")}</p>}
    </section>
  );
}
