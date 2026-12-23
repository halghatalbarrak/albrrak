"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/ui";
import c from "@/components/ui/manage.module.css";
import { useT } from "@/i18n/useT";
import { apiFetch } from "@/lib/api-fetch";
import { useMe } from "@/lib/useMe";
import { CopyLink, RoleFields, type RoleChoice } from "../_RoleFields";
import { muddakirCaps } from "../_roles";

const LIST = "/admin/users";

/** إضافة كادر: بعد الإنشاء يُعرض رابط التفعيل ولا يُعاد تلقائيّاً، فلا يضيع. */
export default function NewStaffPage() {
  const { me } = useMe();
  const t = useT("usersList");
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [choice, setChoice] = useState<RoleChoice>({ roles: ["TEACHER"], staff: [] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const caps = muddakirCaps(me?.roles ?? [], me?.muddakirStaff ?? []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await apiFetch("/api/admin/users", { method: "POST", body: { name: name.trim(), phone: phone.trim(), roles: choice.roles, ...(caps.canEdit ? { muddakirRoles: choice.staff } : {}) } }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { activationUrl?: string; error?: string } | null | undefined;
    setBusy(false);
    if (res?.ok && j?.activationUrl) setLink(j.activationUrl);
    else setError(j?.error ?? t("failed"));
  };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref={LIST} title={t("newTitle")}
      crumbs={[{ label: t("crumbHome"), href: "/" }, { label: t("crumbAdmin") }, { label: t("title"), href: LIST }, { label: t("newTitle") }]}>
      <div className={c.card} style={{ maxWidth: 640, padding: 16 }}>
        {link ? (
          <div className={c.form}>
            <p className={c.note}>{t("created")}</p>
            <CopyLink url={link} />
            <div className={c.acts}><button type="button" className={c.btn} onClick={() => router.push(LIST)}>{t("back")}</button></div>
          </div>
        ) : (
          <form className={c.form} onSubmit={(e) => void create(e)}>
            <div className={c.two}>
              <label className={c.field}>{t("name")}<input required value={name} onChange={(e) => setName(e.target.value)} /></label>
              <label className={c.field}>{t("phone")}<input required dir="ltr" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
            </div>
            <RoleFields value={choice} onChange={setChoice} />
            {error && <p className={c.error} role="alert" style={{ margin: 0 }}>{error}</p>}
            <div className={c.acts}>
              <button type="submit" className={c.btnPrimary} disabled={busy || (!choice.roles.length && !choice.staff.length)}>{t(busy ? "saving" : "create")}</button>
              <button type="button" className={c.btn} onClick={() => router.push(LIST)}>{t("cancel")}</button>
            </div>
          </form>
        )}
      </div>
    </AppShell>
  );
}
