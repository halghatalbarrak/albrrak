import { readdirSync, readFileSync } from "node:fs";
import { Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { DELETE, GET, PATCH, POST } from "@/app/api/admin/holidays/route";
import { mintJwt } from "../testing/auth";
import { createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const URL_ = "http://t/api/admin/holidays";
async function login(role: Role) {
  const authId = `hol-${role}`;
  await createUser(prisma, { roles: [role], authId });
  const jwt = await mintJwt(authId);
  return (handler: (r: Request) => Promise<Response>, method: string, body?: object) =>
    handler(new Request(URL_, { method, headers: { authorization: `Bearer ${jwt}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }));
}
const H = { nameAr: "إجازة تجريبية", startsOn: "2027-01-03", endsOn: "2027-01-14" };

describe("/api/admin/holidays", () => {
  it("تبدأ فارغة، والمدير يضيف ويعدّل ويحذف، وكلّ فعلٍ مسجَّل", async () => {
    const call = await login(Role.CIRCLE_MANAGER);
    expect(await (await call(GET, "GET")).json()).toEqual({ holidays: [] });
    const { id } = (await (await call(POST, "POST", H)).json()) as { id: string };
    expect((await call(PATCH, "PATCH", { ...H, id, endsOn: "2027-01-20" })).status).toBe(200);
    expect(await (await call(GET, "GET")).json()).toEqual({ holidays: [{ ...H, id, endsOn: "2027-01-20" }] });
    expect((await call(DELETE, "DELETE", { id })).status).toBe(200);
    expect(await (await call(GET, "GET")).json()).toEqual({ holidays: [] });
    expect((await prisma.auditLog.findMany({ where: { entity: "AnnualHoliday" }, orderBy: { at: "asc" } })).map((a) => a.action)).toEqual(["CREATE", "UPDATE", "DELETE"]);
  });

  it.each([
    ["بلا اسم", { ...H, nameAr: " " }, "holidayNameRequired"],
    ["نهايةٌ قبل البداية", { ...H, endsOn: "2027-01-01" }, "holidayEndBeforeStart"],
    ["يومٌ لا وجود له", { ...H, endsOn: "2027-02-30" }, "holidayDateInvalid"],
    ["سنةٌ خاطئة", { ...H, endsOn: "2037-01-14" }, "holidayTooLong"],
  ])("%s ⟵ ٤٠٠", async (_n, body, key) => {
    const res = await (await login(Role.SUPER_ADMIN))(POST, "POST", body);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ key });
  });

  it("المعلّم ⟵ ٤٠٣ في القراءة والكتابة", async () => {
    const call = await login(Role.TEACHER);
    expect((await call(GET, "GET")).status).toBe(403);
    expect((await call(POST, "POST", H)).status).toBe(403);
    expect(await prisma.annualHoliday.count()).toBe(0);
  });
});

describe("ترحيل إجازات ٢٠٢٧", () => {
  it("يضيف ما ليس موجوداً وحده، ولا يمسّ القائم، وإعادته لا تكرّر", async () => {
    const dir = readdirSync("prisma/migrations").find((d) => d.endsWith("_seed_annual_holidays"))!;
    const sql = readFileSync(`prisma/migrations/${dir}/migration.sql`, "utf8");
    const mine = await prisma.annualHoliday.create({ data: { nameAr: "أدخلها المدير", startsOn: new Date("2027-02-26"), endsOn: new Date("2027-03-13"), createdBy: "u" } });
    await prisma.$executeRawUnsafe(sql);
    await prisma.$executeRawUnsafe(sql);
    const rows = await prisma.annualHoliday.findMany({ orderBy: { startsOn: "asc" } });
    expect(rows.map((r) => [r.startsOn, r.endsOn].map((d) => d.toISOString().slice(0, 10)).join(" "))).toEqual([
      "2027-01-08 2027-01-16", "2027-02-19 2027-02-22", "2027-02-26 2027-03-13", "2027-05-07 2027-05-22", "2027-06-25 2027-08-21",
    ]);
    expect(rows[2]).toEqual(mine);
  });
});
