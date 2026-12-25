"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Html5Qrcode } from "html5-qrcode";

import s from "@/components/baydar/baydar.module.css";
import { call, type Fruit } from "@/components/baydar/client";
import { FruitPicture } from "@/components/baydar/Fruit";
import { AppShell, Skeleton } from "@/components/ui";
import m from "@/components/ui/manage.module.css";
import { useLocale, useT } from "@/i18n/useT";
import { fill, num } from "@/lib/ui-format";
import { useMe } from "@/lib/useMe";

interface Lookup { studentId: string; name: string; balance: number }

/**
 * «الجني» لأمين البيدر وحده: يمسح رمز الطالب أو يكتبه ⟵ اسمه ورصيده ⟵ ثماره ⟵ تأكيد.
 * الكاميرا طبقةُ راحة؛ إن تعذّرت بقيت خانة الرقم. القواعد كلّها في الخادم.
 */
export default function SellPage() {
  const tp = useT("pages"), t = useT("sell"), tm = useT("market"), locale = useLocale();
  const { me } = useMe();
  const seller = me?.roles.includes("SELLER");
  const [items, setItems] = useState<Fruit[] | null>(null);
  const [manual, setManual] = useState("");
  const [code, setCode] = useState("");
  const [student, setStudent] = useState<Lookup | null>(null);
  const [picked, setPicked] = useState<Fruit | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const scanner = useRef<Html5Qrcode | null>(null);
  const n = (x: number) => num(x, locale);

  const stopScanner = useCallback(async () => {
    const x = scanner.current;
    scanner.current = null;
    if (x) try { await x.stop(); x.clear(); } catch { /* توقّفٌ آمن */ }
    setScanning(false);
  }, []);
  useEffect(() => () => { void stopScanner(); }, [stopScanner]);

  const reset = () => { setStudent(null); setPicked(null); setItems(null); setCode(""); setManual(""); };

  const lookup = useCallback(async (raw: string) => {
    setErr(null); setOk(null);
    const c = raw.trim().toUpperCase();
    if (!c) { setErr(tp("enterCode")); return; }
    const r = await call<Lookup>(`/api/market/lookup?code=${encodeURIComponent(c)}`);
    if (!r.data) { setErr(r.error ?? tp("codeInvalid")); return; }
    setCode(c); setStudent(r.data);
    const i = await call<{ items: Fruit[] }>(`/api/market/items?studentId=${encodeURIComponent(r.data.studentId)}`);
    if (i.data) setItems(i.data.items); else setErr(i.error ?? tm("errFetchItems"));
  }, [tp, tm]);

  // بدء المسح بضغطة، لا نطلب إذن الكاميرا تلقائيّاً.
  const startScan = async () => {
    setErr(null);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const x = new Html5Qrcode("qr-reader");
      scanner.current = x;
      setScanning(true);
      await x.start({ facingMode: "environment" }, { fps: 10, qrbox: 220 }, (text: string) => {
        void stopScanner().then(() => { setManual(text.trim().toUpperCase()); return lookup(text); });
      }, () => { /* إخفاق فكّ إطارٍ واحد */ });
    } catch {
      scanner.current = null;
      setScanning(false);
      setErr(tp("cameraFailed"));
    }
  };

  const sell = async () => {
    if (!student || !picked) return;
    setBusy(true); setErr(null); setOk(null);
    const r = await call<{ itemName: string; pricePaid: number; balanceAfter: number }>("/api/market/sell", { method: "POST", body: { code, marketItemId: picked.id } });
    setBusy(false);
    if (r.data) setOk(fill(tp("pickedDone"), { p0: r.data.itemName, p1: n(r.data.pricePaid), p2: student.name, p3: n(r.data.balanceAfter) }));
    else setErr(r.error ?? tp("pickFailed"));
    reset(); // الرمز يُستعمل مرّةً، أو انتهى أثناء ذلك
  };

  return (
    <AppShell roles={me?.roles ?? []} userName={me?.name} activeHref="/sell"
      title={tp("picking")} crumbs={[{ label: tp("home"), href: "/" }, { label: tp("baydar"), href: "/bidder" }, { label: tp("picking") }]}>
      {!me ? <Skeleton height={260} /> : !seller ? <p role="alert" className={m.error}>{tp("pickingOnly")}</p> : (
        <div className={s.page} data-testid="sell">
          {err && <p role="alert" className={m.error}>{err}</p>}
          {ok && <p role="status" className={`${s.box} ${s.alert}`}><b>{ok}</b></p>}

          {!student ? (
            <section className={s.box} style={{ maxWidth: 460 }}>
              <p className={s.sub}>{t("scanHint")}</p>
              {/* حاوية الماسح تبقى في الصفحة ليجدها html5-qrcode. */}
              <div id="qr-reader" className={s.scan} style={{ display: scanning ? "block" : "none" }} />
              {scanning
                ? <button type="button" className={m.btn} onClick={() => void stopScanner()}>{t("stopCamera")}</button>
                : <button type="button" className={m.btnPrimary} onClick={() => void startScan()}>{t("scanWithCamera")}</button>}
              <label className={m.field}>{tp("backupNumber")}<input className={s.codeInput} value={manual} maxLength={12} autoComplete="off" placeholder="A7K2M9" onChange={(e) => setManual(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void lookup(manual); }} /></label>
              <button type="button" className={m.btn} disabled={!manual.trim()} onClick={() => void lookup(manual)}>{t("search")}</button>
            </section>
          ) : <>
            <div className={s.hero} data-testid="sell-student">
              <div><small>{student.name}</small><b>{n(student.balance)}</b> {tm("storePoints")}</div>
              <button type="button" className={m.btn} onClick={() => { reset(); setOk(null); setErr(null); }}>{t("cancelOtherStudent")}</button>
            </div>
            <h2>{t("chooseFruit")}</h2>
            {!items ? !err && <Skeleton height={220} /> : items.length === 0 ? <p className={m.empty}>{t("noFruitsNow")}</p> : (
              <ul className={s.grid}>
                {items.map((i) => {
                  const afford = student.balance >= i.pricePoints;
                  return (
                    <li key={i.id}><button type="button" className={`${s.card} ${picked?.id === i.id ? s.alert : ""}`} aria-pressed={picked?.id === i.id} disabled={!afford || busy} onClick={() => setPicked(i)}>
                      <FruitPicture item={i} />
                      <b>{i.nameAr}</b>
                      <span className={s.foot}>
                        <span className={s.between}><span className={s.points}>{fill(tm("nPoints"), { n: n(i.pricePoints) })}</span>{i.stock !== null && <span className={s.sub}>{fill(tm("leftN"), { n: n(i.stock) })}</span>}</span>
                        {!afford && <span className={s.sub}>{t("insufficientBalance")}</span>}
                      </span>
                    </button></li>
                  );
                })}
              </ul>
            )}
            {picked && (
              <div className={`${s.box} ${s.confirm}`} data-testid="sell-confirm">
                <div className={s.between}>
                  <span><b>{picked.nameAr}</b><br /><span className={s.sub}>{fill(t("after"), { n: n(student.balance - picked.pricePoints) })}</span></span>
                  <button type="button" className={m.btnPrimary} disabled={busy} onClick={() => void sell()}>{fill(t("deliver"), { n: n(picked.pricePoints) })}</button>
                </div>
              </div>
            )}
          </>}
        </div>
      )}
    </AppShell>
  );
}
