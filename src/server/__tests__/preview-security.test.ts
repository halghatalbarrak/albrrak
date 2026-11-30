import { Role } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { requireAuth, assertNotPreview, type Actor } from "../auth";
import {
  assertCanStartPreview, startPreview,
  signImpersonation, IMPERSONATION_COOKIE,
} from "../impersonation";
import { AuthorizationError, ValidationError } from "../errors";
import { prisma, resetDb } from "../testing/helpers";
import { createUser } from "../testing/factories";
import { mintJwt } from "../testing/auth";

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

const nowSec = () => Math.floor(Date.now() / 1000);

async function reqFor(authId: string, cookie?: string, method = "GET"): Promise<Request> {
  const jwt = await mintJwt(authId);
  const headers: Record<string, string> = { authorization: `Bearer ${jwt}` };
  if (cookie) headers.cookie = `${IMPERSONATION_COOKIE}=${cookie}`;
  return new Request("http://localhost/api/x", { method, headers });
}

const actorOf = (id: string, roles: Role[]): Actor =>
  ({ id, roles, realActorId: id, impersonating: false, previewMode: false });

// ═══════════════ حُرّاس بدء المعاينة ═══════════════
describe("حُرّاس بدء المعاينة (assertCanStartPreview)", () => {
  it("CIRCLE_MANAGER يبدأ معاينة ولي الأمر", async () => {
    const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    await expect(assertCanStartPreview(actorOf(manager.id, [Role.CIRCLE_MANAGER]), guardian.id, prisma))
      .resolves.toMatchObject({ nameAsInId: guardian.nameAsInId });
  });

  it("SUPER_ADMIN يبدأ معاينة", async () => {
    const admin = await createUser(prisma, { roles: [Role.SUPER_ADMIN] });
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    await expect(assertCanStartPreview(actorOf(admin.id, [Role.SUPER_ADMIN]), guardian.id, prisma))
      .resolves.toBeDefined();
  });

  it("TEACHER لا يبدأ معاينة ⟵ AuthorizationError", async () => {
    const teacher = await createUser(prisma, { roles: [Role.TEACHER] });
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    await expect(assertCanStartPreview(actorOf(teacher.id, [Role.TEACHER]), guardian.id, prisma))
      .rejects.toBeInstanceOf(AuthorizationError);
  });

  it("لا معاينة للنفس ⟵ ValidationError", async () => {
    const admin = await createUser(prisma, { roles: [Role.SUPER_ADMIN] });
    await expect(assertCanStartPreview(actorOf(admin.id, [Role.SUPER_ADMIN]), admin.id, prisma))
      .rejects.toBeInstanceOf(ValidationError);
  });

  it("لا معاينة أثناء انتحال ⟵ AuthorizationError", async () => {
    const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER] });
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    const actor: Actor = { id: manager.id, roles: [Role.CIRCLE_MANAGER], realActorId: manager.id, impersonating: true, previewMode: false };
    await expect(assertCanStartPreview(actor, guardian.id, prisma))
      .rejects.toBeInstanceOf(AuthorizationError);
  });
});

// ═══════════════ حصار الكتابة في وضع المعاينة ═══════════════
describe("حصار الكتابة في وضع المعاينة (previewModeReadOnly)", () => {
  it("GET في وضع المعاينة ⟵ مسموح — actor.previewMode=true", async () => {
    const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER], authId: "auth-mgr-prev" });
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    const payload = await startPreview(actorOf(manager.id, [Role.CIRCLE_MANAGER]), guardian.id, prisma);
    const cookie = signImpersonation(payload);
    const actor = await requireAuth(await reqFor("auth-mgr-prev", cookie, "GET"), prisma);
    expect(actor.previewMode).toBe(true);
    expect(actor.id).toBe(guardian.id);
  });

  it("POST في وضع المعاينة ⟵ AuthorizationError (previewModeReadOnly)", async () => {
    const manager = await createUser(prisma, { roles: [Role.CIRCLE_MANAGER], authId: "auth-mgr-post" });
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    const payload = await startPreview(actorOf(manager.id, [Role.CIRCLE_MANAGER]), guardian.id, prisma);
    const cookie = signImpersonation(payload);
    await expect(requireAuth(await reqFor("auth-mgr-post", cookie, "POST"), prisma))
      .rejects.toBeInstanceOf(AuthorizationError);
  });

  it("PATCH في وضع المعاينة ⟵ AuthorizationError", async () => {
    const admin = await createUser(prisma, { roles: [Role.SUPER_ADMIN], authId: "auth-adm-patch" });
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    const payload = await startPreview(actorOf(admin.id, [Role.SUPER_ADMIN]), guardian.id, prisma);
    const cookie = signImpersonation(payload);
    await expect(requireAuth(await reqFor("auth-adm-patch", cookie, "PATCH"), prisma))
      .rejects.toBeInstanceOf(AuthorizationError);
  });

  it("DELETE في وضع المعاينة ⟵ AuthorizationError", async () => {
    const admin = await createUser(prisma, { roles: [Role.SUPER_ADMIN], authId: "auth-adm-del" });
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    const payload = await startPreview(actorOf(admin.id, [Role.SUPER_ADMIN]), guardian.id, prisma);
    const cookie = signImpersonation(payload);
    await expect(requireAuth(await reqFor("auth-adm-del", cookie, "DELETE"), prisma))
      .rejects.toBeInstanceOf(AuthorizationError);
  });
});

// ═══════════════ assertNotPreview ═══════════════
describe("assertNotPreview", () => {
  it("في وضع المعاينة ⟵ AuthorizationError", () => {
    const actor: Actor = { id: "x", roles: [], realActorId: "x", impersonating: true, previewMode: true };
    expect(() => assertNotPreview(actor)).toThrow(AuthorizationError);
  });

  it("خارج وضع المعاينة ⟵ لا رمي", () => {
    const actor: Actor = { id: "x", roles: [], realActorId: "x", impersonating: false, previewMode: false };
    expect(() => assertNotPreview(actor)).not.toThrow();
  });
});

// ═══════════════ TEACHER لا يقبل كوكي المعاينة ═══════════════
describe("فشلٌ آمن: مَن ليس CIRCLE_MANAGER/SUPER_ADMIN لا يُقبَل", () => {
  it("كوكي ro=1 بفاعل TEACHER ⟵ تُتجاهَل (الفاعل الحقيقيّ فقط)", async () => {
    const teacher = await createUser(prisma, { roles: [Role.TEACHER], authId: "auth-teacher-ro" });
    const guardian = await createUser(prisma, { roles: [Role.GUARDIAN] });
    const cookie = signImpersonation({ act: teacher.id, imp: guardian.id, iat: nowSec(), ro: 1 });
    const req = await reqFor("auth-teacher-ro", cookie, "GET");
    const actor = await requireAuth(req, prisma);
    expect(actor.id).toBe(teacher.id);
    expect(actor.previewMode).toBe(false);
  });
});
