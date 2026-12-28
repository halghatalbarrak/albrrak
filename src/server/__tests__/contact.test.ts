import { Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { GET, PUT } from "@/app/api/admin/contact/route";
import { readContact } from "../contact";
import { mintJwt } from "../testing/auth";
import { createUser } from "../testing/factories";
import { prisma, resetDb } from "../testing/helpers";

beforeEach(() => resetDb());
afterAll(() => prisma.$disconnect());

let seq = 0;
async function call(role: Role, phone?: unknown): Promise<Response> {
  const authId = `contact-${++seq}`;
  await createUser(prisma, { roles: [role], authId });
  const headers = { authorization: `Bearer ${await mintJwt(authId)}`, "content-type": "application/json" };
  return phone === undefined ? GET(new Request("http://t/api/admin/contact", { headers })) : PUT(new Request("http://t/api/admin/contact", { method: "PUT", headers, body: JSON.stringify({ phone }) }));
}

describe("رقم التواصل على صور النشر", () => {
  it("يُحفظ بصيغةٍ واحدة في صفٍّ واحد، والفارغ يمسحه", async () => {
    expect(await readContact()).toBeNull();
    expect((await call(Role.SUPER_ADMIN, "0500000000")).status).toBe(200);
    expect((await call(Role.CIRCLE_MANAGER, "+966 50 000 0001")).status).toBe(200);
    expect(await readContact()).toBe("966500000001");
    expect(await prisma.setting.count({ where: { key: "contact.phone" } })).toBe(1);
    expect(await (await call(Role.SUPER_ADMIN)).json()).toEqual({ phone: "966500000001" });
    await call(Role.SUPER_ADMIN, " ");
    expect(await readContact()).toBeNull();
  });
  it("يرفض ما ليس رقماً، ويبقى السابق", async () => {
    await call(Role.SUPER_ADMIN, "0500000000");
    for (const bad of ["12", "abc", 5, null]) expect((await call(Role.SUPER_ADMIN, bad)).status).toBeGreaterThanOrEqual(400);
    expect(await readContact()).toBe("966500000000");
  });
  it("للإدارة وحدها", async () => {
    for (const role of [Role.TEACHER, Role.GUARDIAN, Role.STUDENT, Role.DONOR]) {
      expect((await call(role)).status).toBe(403);
      expect((await call(role, "0500000000")).status).toBe(403);
    }
  });
});
