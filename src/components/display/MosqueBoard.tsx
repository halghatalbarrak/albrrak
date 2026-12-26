import { BOARD, PRAYER_NAME, spanAr } from "@/i18n/ar/display-board";
import { BOARD_ROWS, nextPrayer, type PrayerDay } from "@/lib/display-board";
import { DECOR } from "@/lib/brand-assets";
import { addDays, hijriParts } from "@/lib/hijri-month";
import { makkahDayDate } from "@/lib/makkah-day";
import { fill, hijriDayMonth, weekday } from "@/lib/ui-format";
import b from "./board.module.css";

const hhmm = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Riyadh", hour: "numeric", minute: "2-digit", hour12: true });
/** 3:05 بلا ص/م. */
const time = (ms: number) => hhmm.format(ms).replace(/\s?[AP]M$/i, "");

/** الشاشة الافتراضيّة: الساعة، والصلاة القادمة، ومواعيد الحلقات، ومواقيت اليوم، والإعلان. */
export function MosqueBoard({ prayers, ad, nowMs, hijriAdjust }: { prayers: readonly PrayerDay[]; ad: string | null; nowMs: number; hijriAdjust: number }) {
  const day = makkahDayDate(new Date(nowMs)), hijri = addDays(day, hijriAdjust);
  const today = prayers.find((p) => p.day === day), next = nextPrayer(prayers, nowMs);
  return (
    <div className={b.board} data-testid="tv-board" data-bar={!!ad}>
      <img src={DECOR.homeRehal} alt="" className={b.photo} />
      <header className={b.head}>
        <span className={b.logo}><img src="/png/logo.png" alt="" /></span>
        <div><h1>{BOARD.title}</h1><p>{weekday(day, "ar")} {hijriDayMonth(hijri, "ar")} {hijriParts(hijri).year}</p></div>
      </header>
      <div className={b.now}>
        <b className={b.clock} dir="ltr">{time(nowMs)}</b>
        {next && <div className={b.next} data-testid="tv-next"><span>{BOARD.next}</span><b>{PRAYER_NAME[next.prayer]}</b><span>{fill(BOARD.after, { t: spanAr(next.minutes) })}</span></div>}
      </div>
      <div className={b.verse}><p>{BOARD.verse}</p><small>{BOARD.verseRef}</small><img src={DECOR.divider} alt="" /></div>
      <ul className={b.shows}>{BOARD.shows.map(([name, when]) => <li key={name}><b>{name}</b><span>{when}</span></li>)}</ul>
      {today && (
        <ol className={b.prayers}>
          {BOARD_ROWS.map((k) => <li key={k} data-next={k === next?.prayer || undefined}><span>{PRAYER_NAME[k]}</span><b dir="ltr">{time(today.at[k])}</b></li>)}
        </ol>
      )}
      {ad && <p className={b.bar} data-testid="tv-bar"><b>{BOARD.ad}</b><span data-long={ad.length > 70 || undefined}>{ad}</span></p>}
    </div>
  );
}
