import type { BrandAssetKey } from "@/lib/brand-assets";

// باب كلّ صفحة: صورته ونصّه. تُستنتج من المسار مرّةً واحدة في AppShell، والأطول بادئةً يغلب.
// ما ليس هنا بلا بطاقة: الرئيسية، ولوحة الإدارة، و«رحلتي»، وشاشات العرض.
export interface Door { asset: BrandAssetKey; text: string }
const door = (asset: BrandAssetKey, text = asset.slice("section.".length)): Door => ({ asset, text });

const DOORS: [Door, string[]][] = [
  [door("section.unified"), ["/admin/unified"]],
  [door("section.circles"), ["/admin/circles", "/admin/attendance", "/admin/attendance-lock", "/admin/arifs", "/admin/substitutes"]],
  [door("section.students"), ["/admin/students", "/admin/applications", "/admin/approvals", "/admin/enrollment", "/admin/placement", "/admin/under-13"]],
  [door("section.reports"), ["/admin/report", "/admin/reports", "/admin/analytics"]],
  [door("section.harvest"), ["/admin/hasad"]],
  [door("section.curricula"), ["/programs", "/admin/programs"]],
  [door("section.points"), ["/admin/economy", "/admin/gamification"]],
  [door("section.market"), ["/admin/market", "/bidder", "/market", "/sell"]],
  [door("section.events"), ["/admin/events"]],
  [door("section.muddakir"), ["/admin/muddakir"]],
  [door("section.muddakir", "muddakirSupervisor"), ["/muddakir/supervisor"]],
  [door("section.muddakir", "muddakirExaminer"), ["/muddakir/recitation"]],
  [door("section.muddakir", "muddakirHafiz"), ["/muddakir"]],
  [door("section.muddakir", "mosqueScreen"), ["/admin/display"]],
  [door("section.family"), ["/guardian"]],
  [door("section.family", "messages"), ["/messages"]],
  [door("section.settings"), ["/admin/users", "/admin/login-links", "/admin/lists", "/admin/holidays", "/admin/trash", "/admin/brand-images"]],
];
const BY_PREFIX = DOORS.flatMap(([d, paths]) => paths.map((p) => [p, d] as const)).sort((a, b) => b[0].length - a[0].length);

/** صفحات إدارة المُدَّكِر يدخلها المشرف والمعلّم أيضاً، ولكلٍّ نصّه بحسب قسمه من الشريط. */
const OF_SECTION: Record<string, string> = { muddakir: "muddakirSupervisor", muddakirCircle: "muddakirCircle" };

export function sectionDoor(pathname: string, section?: string): Door | null {
  const found = BY_PREFIX.find(([p]) => pathname === p || pathname.startsWith(`${p}/`))?.[1] ?? null;
  const text = found?.text === "muddakir" && section ? OF_SECTION[section] : undefined;
  return found && text ? { ...found, text } : found;
}
