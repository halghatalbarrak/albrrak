"use client";

import { useEffect, useState } from "react";

import { supabaseBrowser } from "@/lib/supabase-browser";
import { useMe } from "@/lib/useMe";
import { AppShell, Card, Button, Select, ui, sp } from "@/components/ui";
import type { HafizLogin } from "@/server/muddakir-add-hafiz";
import { fill } from "@/lib/ui-format";
import { tMuddakir, stageLabel } from "@/i18n/ar/muddakir";

// صفحة إضافة حافظ جديد مباشرةً (ج-١٧ب) — المدير فقط. ثلاث مراحل: نموذج → معاينة → نجاح.

interface Supervisor { id: string; name: string; load: number; max: number; full: boolean }

async function getToken(): Promise<string | null> {
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  return session?.access_token ?? null;
}

const fieldStyle: React.CSSProperties = { display: "flex", flexDirection: "column", gap: sp(1) };
const labelStyle: React.CSSProperties = { fontSize: ui.text.xs, fontWeight: 600 };
const inputStyle: React.CSSProperties = {
  fontSize: ui.text.xs,
  padding: `${sp(1)} ${sp(2)}`,
  borderRadius: 6,
  border: `1px solid ${ui.color.border}`,
  width: "100%",
  boxSizing: "border-box",
};

const STAGES = [1, 2, 3, 4, 5, 6];

export default function AddHafizPage() {
  const { me } = useMe();
  const [supervisors, setSupervisors] = useState<Supervisor[]>([]);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [gender, setGender] = useState<"MALE" | "FEMALE">("MALE");
  const [supervisorId, setSupervisorId] = useState("");
  const [track, setTrack] = useState<"1" | "2" | "3">("1");
  const [isLegacy, setIsLegacy] = useState(false);
  const [stage, setStage] = useState("1");
  const [startPage, setStartPage] = useState("");
  const [fromNas, setFromNas] = useState(false);
  const turn = (nas: boolean) => { setFromNas(nas); setStage(nas ? "6" : "1"); setStartPage(""); };

  const [step, setStep] = useState<"form" | "preview" | "done">("form");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [login, setLogin] = useState<HafizLogin | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void (async () => {
      const t = await getToken();
      if (!t) return;
      const res = await fetch("/api/muddakir", { headers: { authorization: `Bearer ${t}` } });
      if (res.ok) {
        const data = (await res.json()) as { supervisors: Supervisor[] };
        setSupervisors(data.supervisors ?? []);
      }
    })();
  }, []);

  function validate(): string | null {
    if (!name.trim()) return `${tMuddakir("addHafizName")} مطلوب`;
    if (phone.trim() && !/^966\d{9}$/.test(phone.trim())) return "صيغة الجوال غير صحيحة (966 + ٩ أرقام)";
    if (isLegacy && startPage.trim()) {
      const p = Number(startPage);
      if (!Number.isInteger(p) || p < 1 || p > 604) return "الصفحة بين ١ و٦٠٤";
    }
    return null;
  }

  function goPreview() {
    setError(null);
    const err = validate();
    if (err) { setError(err); return; }
    setStep("preview");
  }

  async function save() {
    setSaving(true); setError(null);
    const t = await getToken();
    if (!t) { setError(tMuddakir("needLogin")); setSaving(false); return; }
    const res = await fetch("/api/muddakir/add-hafiz", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${t}` },
      body: JSON.stringify({
        name: name.trim(),
        phone: phone.trim() || undefined,
        birthDate: birthDate || undefined,
        gender,
        supervisorId: supervisorId || undefined,
        track: Number(track),
        isLegacy,
        fromNas,
        stage: isLegacy ? Number(stage) : 1,
        startPage: isLegacy && startPage.trim() ? Number(startPage) : undefined,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { studentId: string; login?: HafizLogin };
      setLogin(data.login ?? null);
      setSavedId(data.studentId);
      setStep("done");
    } else {
      const j = (await res.json()) as { error?: string };
      setError(j.error ?? tMuddakir("genericError"));
    }
    setSaving(false);
  }

  function resetForm() {
    setName(""); setPhone(""); setBirthDate(""); setGender("MALE");
    setSupervisorId(""); setTrack("1"); setIsLegacy(false); turn(false);
    setError(null); setSavedId(null); setLogin(null); setCopied(false); setStep("form");
  }

  const supName = supervisors.find((s) => s.id === supervisorId)?.name ?? "—";
  const trackLabel = track === "1" ? tMuddakir("track1") : track === "2" ? tMuddakir("track2") : tMuddakir("track3");

  return (
    <AppShell
      roles={me?.roles ?? []} muddakirStaff={me?.muddakirStaff ?? []} isHafiz={me?.isMuddakirHafiz} userName={me?.name}
      activeHref="/admin/muddakir/add-hafiz"
      title={tMuddakir("addHafizTitle")}
      crumbs={[
        { label: tMuddakir("crumbHome"), href: "/" },
        { label: tMuddakir("crumbAdmin") },
        { label: "مُدَّكِر", href: "/admin/muddakir" },
        { label: tMuddakir("addHafizTitle") },
      ]}
    >

      {step === "form" && (
        <Card style={{ padding: sp(4), display: "flex", flexDirection: "column", gap: sp(3), maxWidth: 480 }}>
          <div style={fieldStyle}>
            <label style={labelStyle}>{tMuddakir("addHafizName")} *</label>
            <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle}>{tMuddakir("addHafizPhone")}</label>
            <input style={inputStyle} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="966xxxxxxxxx" dir="ltr" />
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle}>{tMuddakir("addHafizBirthDate")}</label>
            <input type="date" style={inputStyle} value={birthDate} onChange={(e) => setBirthDate(e.target.value)} dir="ltr" />
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle}>{tMuddakir("addHafizGender")}</label>
            <Select value={gender} onChange={(e) => setGender(e.target.value as "MALE" | "FEMALE")}>
              <option value="MALE">{tMuddakir("addHafizGenderMale")}</option>
              <option value="FEMALE">{tMuddakir("addHafizGenderFemale")}</option>
            </Select>
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle}>{tMuddakir("addHafizSupervisor")}</label>
            <Select value={supervisorId} onChange={(e) => setSupervisorId(e.target.value)}>
              <option value="">{tMuddakir("noSupervisor")}</option>
              {supervisors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}{s.full ? ` (${tMuddakir("supervisorFull")})` : ""}
                </option>
              ))}
            </Select>
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle}>{tMuddakir("addHafizTrack")}</label>
            <Select value={track} onChange={(e) => setTrack(e.target.value as "1" | "2" | "3")}>
              <option value="1">{tMuddakir("track1")}</option>
              <option value="2">{tMuddakir("track2")}</option>
              <option value="3">{tMuddakir("track3")}</option>
            </Select>
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle}>{tMuddakir("addHafizType")}</label>
            <div style={{ display: "flex", gap: sp(4) }}>
              <label style={{ display: "flex", gap: sp(1), alignItems: "center", cursor: "pointer" }}>
                <input type="radio" name="hafizType" checked={!isLegacy} onChange={() => setIsLegacy(false)} />
                {tMuddakir("addHafizNew")}
              </label>
              <label style={{ display: "flex", gap: sp(1), alignItems: "center", cursor: "pointer" }}>
                <input type="radio" name="hafizType" checked={isLegacy} onChange={() => setIsLegacy(true)} />
                {tMuddakir("addHafizOld")}
              </label>
            </div>
          </div>

          <div style={fieldStyle}>
            <label style={labelStyle} htmlFor="direction">{tMuddakir("direction")}</label>
            <Select id="direction" value={fromNas ? "nas" : "baqarah"} onChange={(e) => turn(e.target.value === "nas")}>
              <option value="baqarah">{tMuddakir("fromBaqarah")}</option>
              <option value="nas">{tMuddakir("fromNas")}</option>
            </Select>
            <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{tMuddakir(fromNas ? "fromNasHint" : "fromBaqarahHint")}</span>
          </div>

          {isLegacy && (
            <>
              <div style={fieldStyle}>
                <label style={labelStyle}>{tMuddakir("addHafizStage")}</label>
                <Select value={stage} onChange={(e) => setStage(e.target.value)}>
                  {STAGES.map((s) => <option key={s} value={String(s)}>{stageLabel(s)}</option>)}
                </Select>
              </div>
              <div style={fieldStyle}>
                <label style={labelStyle}>{tMuddakir("addHafizStartPage")}</label>
                <input style={inputStyle} type="number" min={1} max={604} value={startPage} onChange={(e) => setStartPage(e.target.value)} dir="ltr" />
                <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{tMuddakir("enrollStartPageHint")}</span>
              </div>
            </>
          )}

          {error && <p style={{ color: ui.color.danger, margin: 0, fontSize: ui.text.xs }}>{error}</p>}

          <Button type="button" size="sm" onClick={goPreview}>
            {tMuddakir("addHafizPreviewTitle")} ←
          </Button>
        </Card>
      )}

      {step === "preview" && (
        <Card style={{ padding: sp(4), display: "flex", flexDirection: "column", gap: sp(3), maxWidth: 480 }}>
          <h3 style={{ margin: 0, fontSize: ui.text.base, fontWeight: 700 }}>{tMuddakir("addHafizPreviewTitle")}</h3>
          <table style={{ fontSize: ui.text.xs, borderCollapse: "collapse", width: "100%" }}>
            <tbody>
              {([
                [tMuddakir("addHafizName"), name],
                [tMuddakir("addHafizPhone"), phone || "—"],
                [tMuddakir("addHafizBirthDate"), birthDate || "—"],
                [tMuddakir("addHafizGender"), gender === "MALE" ? tMuddakir("addHafizGenderMale") : tMuddakir("addHafizGenderFemale")],
                [tMuddakir("addHafizSupervisor"), supName],
                [tMuddakir("addHafizTrack"), trackLabel],
                [tMuddakir("addHafizType"), isLegacy ? tMuddakir("addHafizOld") : tMuddakir("addHafizNew")],
                [tMuddakir("direction"), tMuddakir(fromNas ? "fromNas" : "fromBaqarah")],
                ...(isLegacy ? [[tMuddakir("addHafizStage"), stageLabel(Number(stage))], [tMuddakir("addHafizStartPage"), startPage || "—"]] : []),
              ] as [string, string][]).map(([k, v]) => (
                <tr key={k} style={{ borderBottom: `1px solid ${ui.color.border}` }}>
                  <td style={{ padding: `${sp(1)} ${sp(2)} ${sp(1)} 0`, fontWeight: 600, whiteSpace: "nowrap" }}>{k}</td>
                  <td style={{ padding: `${sp(1)} 0` }}>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {error && <p style={{ color: ui.color.danger, margin: 0, fontSize: ui.text.xs }}>{error}</p>}
          <div style={{ display: "flex", gap: sp(2) }}>
            <Button type="button" size="sm" variant="ghost" onClick={() => setStep("form")} disabled={saving}>
              {tMuddakir("addHafizBack")}
            </Button>
            <Button type="button" size="sm" onClick={() => void save()} disabled={saving}>
              {saving ? "…" : tMuddakir("addHafizSaveBtn")}
            </Button>
          </div>
        </Card>
      )}

      {step === "done" && (
        <Card style={{ padding: sp(4), display: "flex", flexDirection: "column", gap: sp(3), maxWidth: 480 }}>
          <p style={{ color: ui.color.success, margin: 0, fontWeight: 600 }}>{tMuddakir("addHafizSuccess")}</p>
          {savedId && <p style={{ margin: 0, fontSize: ui.text.xs, color: ui.color.muted }}>ID: {savedId.slice(0, 8)}</p>}
          {login?.state === "CREATED" && (
            <div data-testid="hafiz-link" style={{ display: "flex", flexDirection: "column", gap: sp(2) }}>
              <strong>{tMuddakir("hafizLinkTitle")}</strong>
              <bdi dir="ltr" style={{ overflowWrap: "anywhere", fontSize: ui.text.xs }}>{login.url}</bdi>
              <span style={{ fontSize: ui.text.xs, color: ui.color.muted }}>{tMuddakir("hafizLinkHint")}</span>
              <div style={{ display: "flex", gap: sp(2) }}>
                <a target="_blank" rel="noreferrer" href={`https://wa.me/${login.phone.replace(/\D/g, "")}?text=${encodeURIComponent(fill(tMuddakir("hafizLinkMessage"), { name: login.name, phone: login.phone, url: login.url }))}`}>
                  <Button type="button" size="sm">{tMuddakir("hafizLinkWhatsapp")}</Button>
                </a>
                <Button type="button" size="sm" variant="ghost" onClick={() => void navigator.clipboard.writeText(login.url).then(() => setCopied(true))}>
                  {tMuddakir(copied ? "hafizLinkCopied" : "hafizLinkCopy")}
                </Button>
              </div>
            </div>
          )}
          {login && login.state !== "CREATED" && <p style={{ margin: 0, color: ui.color.danger, fontSize: ui.text.xs }}>{tMuddakir(`hafizLink${login.state}`)}</p>}
          <div style={{ display: "flex", gap: sp(2) }}>
            <Button type="button" size="sm" onClick={resetForm}>
              {tMuddakir("addHafizTitle")} آخر
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => window.location.assign("/admin/muddakir")}>
              {tMuddakir("colHafiz")} ←
            </Button>
          </div>
        </Card>
      )}
    </AppShell>
  );
}
