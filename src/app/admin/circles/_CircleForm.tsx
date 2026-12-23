"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { CircleEditData, TeacherRow } from "@/server/circles";
import { AppShell, Skeleton } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { useMe } from "@/lib/useMe";

const LIST = "/admin/circles";
const EMPTY = { nameAr: "", timeSlot: "MAGHRIB", gender: "MALE", location: "", teacherId: "", endTime: "" };

/** نموذج الحلقة: جديدةٌ بلا id، وتعديلٌ معه. */
export function CircleForm({ id }: { id?: string }) {
  const { me } = useMe();
  const t = useT("circlesList");
  const router = useRouter();
  const [v, setV] = useState<typeof EMPTY | null>(id ? null : EMPTY);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const [list, one] = await Promise.all([apiFetch("/api/admin/circles").catch(() => null), id ? apiFetch(`/api/admin/circles/${id}`).catch(() => null) : undefined]);
      if (list?.ok) setTeachers(((await list.json()) as { teachers?: TeacherRow[] }).teachers ?? []);
      if (!id) return;
      if (!one?.ok) { setError(t("loadFailed")); return; }
      const x = ((await one.json()) as { circle: CircleEditData }).circle;
      setV({ nameAr: x.nameAr, timeSlot: x.timeSlot, gender: x.gender, location: x.location ?? "", teacherId: x.teacherId ?? "", endTime: x.endTime ?? "" });
    })();
  }, [id, t]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await apiFetch(id ? `/api/admin/circles/${id}` : "/api/admin/circles", { method: id ? "PATCH" : "POST", body: v }).catch(() => null);
    if (res?.ok) { router.push(LIST); return; }
    const j = (await res?.json().catch(() => null)) as { error?: string } | null | undefined;
    setError(j?.error ?? t("failed"));
    setBusy(false);
  };
  const bind = (k: keyof typeof EMPTY) => ({ name: k, value: v?.[k] ?? "", onChange: (e: { target: { value: string } }) => setV((x) => x && { ...x, [k]: e.target.value }) });
  const title = t(id ? "editTitle" : "newTitle");

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref={LIST} title={title}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("title"), href: LIST }, { label: title }]}>
      {error && <p className={c.error} role="alert">{error}</p>}
      {!v && !error && <Skeleton height={320} />}
      {v && (
        <form className={`${c.card} ${c.form}`} style={{ maxWidth: 640, padding: 16 }} onSubmit={(e) => void save(e)}>
          <label className={c.field}>{t("name")}<input required {...bind("nameAr")} /></label>
          <div className={c.two}>
            <label className={c.field}>{t("slot")}
              <select {...bind("timeSlot")}>{["ASR", "MAGHRIB", "ISHA"].map((k) => <option key={k} value={k}>{t(`slot${k}`)}</option>)}</select>
            </label>
            <label className={c.field}>{t("gender")}
              <select {...bind("gender")}>{["MALE", "FEMALE"].map((k) => <option key={k} value={k}>{t(k)}</option>)}</select>
            </label>
            <label className={c.field}>{t("teacher")}
              <select {...bind("teacherId")}><option value="">{t("noTeacher")}</option>{teachers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
            </label>
            <label className={c.field}>{t("place")}<input {...bind("location")} /></label>
          </div>
          <label className={c.field}>{t("endTime")}<input type="time" {...bind("endTime")} /><span className={c.sub}>{t("endHint")}</span></label>
          <div className={c.acts}>
            <button type="submit" className={c.btnPrimary} disabled={busy}>{t(busy ? "saving" : "save")}</button>
            <button type="button" className={c.btn} onClick={() => router.push(LIST)}>{t("cancel")}</button>
          </div>
        </form>
      )}
    </AppShell>
  );
}
