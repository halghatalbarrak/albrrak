import { supabaseBrowser } from "@/lib/supabase-browser";

export interface Bound {
  fromSurah: number; fromAyah: number; toSurah: number; toAyah: number;
  sessionId?: string | null;
  savedErrors?: number;
}
export interface NewHifz { kind: "NEW" | "REPEAT" | "COMPLETED" | "NO_TRACK" | "HELD"; bound?: Bound; awaitingApproval?: boolean }
export interface Target {
  status: "ACTIVE" | "NOT_MARAQI" | "INACTIVE";
  newHifz: NewHifz | null;
  tarseekh: Bound[];
  murajaah: { dayNo: number | null; totalStock: number; todaySlice: Bound[] } | null;
  hasTarsikh: boolean;
  hasMuraja: boolean;
}
export interface Qaidah {
  started: boolean; graduated: boolean; deferred: boolean;
  todayResult: "MASTERED" | "NOT_MASTERED" | "DEFERRED" | null;
  consecutiveDeferrals: number; locked: boolean;
  chapterName: string | null; lessonName: string | null;
  lessonIndexInChapter: number | null; lessonsInChapter: number | null; percent: number;
}
export interface SetupStatus { isComplete: boolean; blockers: { key: string }[]; warnings: { key: string }[] }
export interface TrackOption { id: string; nameAr: string; linesPerDay: number; ordinal: number }

export type Grade = "EXCELLENT" | "GOOD" | "WEAK";

/** بيانات القائمة — محضَرةٌ دفعةً واحدة عند تحميل الشاشة (بلا today/qaidah). */
export interface Student {
  studentId: string; name: string;
  program: string | null;
  attendanceStatus: string | null;
  todayHifzDone: boolean; tarseekhDone: boolean | null;
  setupStatus?: SetupStatus;
  stageLabel: string | null;
  hizb: number | null;
  weeklyPercent: number | null;
  weeklyComplete: boolean;
  deferredToday: boolean;
  mustRepeat: boolean;
  started: boolean;
  yesterday: { fromSurah: number; fromAyah: number; toSurah: number; toAyah: number; mastered: boolean } | null;
  required: { tarseekhCount: number; khums: number } | null;
  noTrack?: boolean;
  trackName?: string | null;
  points?: number;
  todayPoints?: number;
  hifzMastered?: boolean | null;
  murajaahDone?: boolean | null;
  lateMinutes?: number | null;
  tarseekhGrade?: Grade | null;
  murajaahGrade?: Grade | null;
  qaidahResult?: "MASTERED" | "NOT_MASTERED" | "DEFERRED" | null;
}

/** قيمة كلّ حدثٍ من بنده التلقائيّ — والغائب لا نقاط له. */
export type PointValues = Partial<Record<string, number>>;
export interface UploadInfo { deadline: string; uploadedAt: string | null }

/** تفاصيل البطاقة — محضَرةٌ per-student عند فتح البطاقة فقط، مع cache. */
export interface PanelDetail {
  today: Target;
  qaidah: Qaidah | null;
  manualGranted: string[];
}

export interface Circle {
  id: string; nameAr: string;
  /** حاضرةٌ حين يرصدها المستخدم نيابةً عن معلّمها. */
  substitute?: { startsOn: string; endsOn: string; teacherName: string };
}
export interface GrantItem { id: string; nameAr: string; value: number; grantSource: string; requiresPresent?: boolean }
export type LockState = "OPEN" | "APPROVED" | "AUTO_LOCKED" | "TEMP_OPEN";
export interface DayLock { state: LockState; locked: boolean; date: string }

/** studentId اختياريّ: إن أُرسِل، يُبطَل cache بطاقة ذلك الطالب بعد نجاح POST. */
export type PostFn = (url: string, body: Record<string, unknown>, okMsg: string, studentId?: string) => Promise<{ ok: boolean; error?: string; key?: string }>;

/** تأشير حضور: تحديثٌ متفائلٌ فوريّ — الزر يتغيّر قبل ردّ الخادم. */
export type MarkAttFn = (studentId: string, status: string) => Promise<void>;

// رمز الجلسة — مُخزَّن بهامش ٦٠ث لتجنّب قراءة localStorage في كل طلب.
let _tok: { value: string; exp: number } | null = null;
export async function token(): Promise<string | null> {
  const now = Date.now();
  if (_tok && _tok.exp - now > 60_000) return _tok.value;
  const { data: { session } } = await supabaseBrowser().auth.getSession();
  if (!session?.access_token) { _tok = null; return null; }
  _tok = { value: session.access_token, exp: session.expires_at ? session.expires_at * 1000 : now + 3_600_000 };
  return _tok.value;
}
