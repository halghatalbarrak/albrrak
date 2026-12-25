import { ayahBefore, audioUrl, DEFAULT_OPTIONS, following, readOptions, type ListenOptions, type PlayPoint } from "./audio";
import { inRange, type AyahRange } from "./marks";
import type { AyahRef } from "./pages";

// مشغّلٌ واحدٌ للصفحة كلّها، خارج React: يبدأ من ضغطة المستخدم نفسها (شرط الجوّال)، ثمّ يعرضه المصحف حين يُفتح.

export type PlayStatus = "idle" | "loading" | "playing" | "gap" | "paused" | "failed";
export interface PlayState { status: PlayStatus; at: AyahRef | null; range: AyahRange | null; options: ListenOptions }

const IDLE: PlayState = { status: "idle", at: null, range: null, options: DEFAULT_OPTIONS };
/** بلا صوتٍ هذه المدّة ⟵ انقطاع. */
const STALL_MS = 15_000;

let state = IDLE;
let point: PlayPoint | null = null;
let sound: HTMLAudioElement | null = null;
let ahead: HTMLAudioElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let owner = "";
const listeners = new Set<() => void>();

const set = (next: Partial<PlayState>) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };
const wait = (ms: number, then: () => void) => { clearTimeout(timer); timer = setTimeout(then, ms); };
const store = (who: string) => `albrrak.listen.${who}`;

function audio(): HTMLAudioElement {
  if (sound) return sound;
  sound = new Audio();
  sound.addEventListener("playing", () => { clearTimeout(timer); if (point) set({ status: "playing" }); });
  sound.addEventListener("waiting", () => { if (state.status === "playing") { set({ status: "loading" }); wait(STALL_MS, fail); } });
  sound.addEventListener("error", () => { if (point && state.status !== "paused") fail(); });
  sound.addEventListener("ended", ended);
  return sound;
}
function fail() {
  sound?.pause();
  set({ status: "failed" });
}
function play() {
  if (!point) return;
  const el = audio(), url = audioUrl(state.options.reciter, point.at);
  set({ status: "loading", at: point.at });
  wait(STALL_MS, fail);
  if (el.src !== url) el.src = url; else if (el.error) el.load(); else el.currentTime = 0;
  // مُنع التشغيل بلا ضغطة ⟵ يبقى جاهزاً لزرّ التشغيل؛ وغيره انقطاع.
  el.play().catch((e: unknown) => {
    const name = (e as { name?: string } | null)?.name;
    if (name === "NotAllowedError") { clearTimeout(timer); set({ status: "paused" }); } else if (name !== "AbortError") fail();
  });
}
function ended() {
  if (!point || !state.range) return;
  const { gap } = state.options;
  const next = following(point, state.range, state.options);
  const pause = gap === "same" ? (sound?.duration || 0) * 1000 : gap * 1000;
  if (!next) { point = null; set({ status: "idle" }); return; }
  point = next;
  // التالية تُطلب أثناء القراءة والمهلة، فلا ينقطع التتابع.
  if (next.at !== state.at) { ahead ??= new Audio(); ahead.preload = "auto"; ahead.src = audioUrl(state.options.reciter, next.at); }
  if (pause <= 0) { play(); return; }
  set({ status: "gap" });
  wait(pause, play);
}

export const player = {
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
  get: () => state,
  server: () => IDLE,
  /** إعدادات الطالب المحفوظة على هذا الجهاز. */
  use(who: string) {
    owner = who;
    let saved: string | null = null;
    try { saved = localStorage.getItem(store(who)); } catch { /* تخزينٌ ممنوع */ }
    set({ options: readOptions(saved) });
  },
  setOptions(change: Partial<ListenOptions>) {
    const options = { ...state.options, ...change };
    const swap = change.reciter && change.reciter !== state.options.reciter;
    set({ options });
    try { localStorage.setItem(store(owner), JSON.stringify(options)); } catch { /* تخزينٌ ممنوع */ }
    if (swap && (state.status === "playing" || state.status === "loading" || state.status === "gap" || state.status === "failed")) play();
  },
  /** يبدأ المقطع من أوّله أو من آيةٍ فيه. */
  start(range: AyahRange, from: AyahRef = { surah: range.fromSurah, ayah: range.fromAyah }) {
    point = { at: from, said: 0, rounds: 0 };
    set({ range });
    play();
  },
  pause() { clearTimeout(timer); sound?.pause(); if (point) set({ status: "paused" }); },
  resume() {
    if (!point) return;
    // انقطع أو لم يبدأ ⟵ الآية من أوّلها، وإلّا من حيث وقف.
    if (state.status === "failed" || !sound || sound.ended || sound.src !== audioUrl(state.options.reciter, point.at)) {
      point = { ...point, at: { ...point.at } }; // آيةٌ «جديدة»: يعود المصحف إلى صفحتها إن قُلِّب أثناء الانقطاع
      play();
      return;
    }
    set({ status: "loading" });
    wait(STALL_MS, fail);
    sound.play().catch(() => fail());
  },
  step(by: 1 | -1) {
    if (!point || !state.range || !state.at) return;
    // من الآية المعروضة: في المهلة يكون الدور قد انتقل إلى ما بعدها.
    const to = by === 1 ? following({ ...point, at: state.at }, state.range, { ayahRepeat: 1, rangeRepeat: 0 })!.at : ayahBefore(state.at);
    if (!to || !inRange(to, state.range)) return;
    point = { at: to, said: 0, rounds: point.rounds };
    play();
  },
  stop() {
    clearTimeout(timer);
    point = null;
    sound?.pause();
    set({ status: "idle", at: null, range: null });
  },
};
