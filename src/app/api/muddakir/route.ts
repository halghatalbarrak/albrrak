import { MuddakirDeliveryMode, MuddakirMode, MuddakirRequestType } from "@prisma/client";

import {
  assignSupervisor,
  enrollInMuddakir,
  enrollTracks,
  listHafizForSupervisor,
  listMuddakirHafiz,
  hasSupervisor,
  listFollowers,
  pauseHafiz,
  returnHafiz,
  setHafizMode,
  setHafizTilawa,
} from "@/server/muddakir-enrollment";
import { setHafizStartStage } from "@/server/muddakir-stages";
import { isPositionLocked, recordLegacyStagesCert, setLegacyPosition } from "@/server/muddakir-legacy";

import { requireMuddakir } from "@/server/muddakir-staff";
import { createRequest, performOrRequest } from "@/server/muddakir-requests";
import { errorResponse } from "@/server/http";
import { verr, aerr } from "@/server/errors";

// GET /api/muddakir — المدير (منصّةٌ أو برنامجٌ): الحفّاظ + المشرفون. المشرف:
// حفّاظه فقط للقراءة. (يقبل أدوار مدّكر المُحصَّرة كما الأدوار العامّة.)
export async function GET(req: Request) {
  try {
    const actor = await requireMuddakir(req, "view");
    // الإداريّ يأخذ لوحة المدير نفسها باطّلاعٍ كامل (و١/§٢)؛ لكن canManage=false فإجراؤه يصير طلباً.
    if (actor.caps.manage || actor.caps.admin) {
      const [hafiz, supervisors, tracks] = await Promise.all([
        listMuddakirHafiz(),
        listFollowers(),
        enrollTracks(),
      ]);
      return Response.json({ canManage: actor.caps.manage, canMove: actor.caps.move, hafiz, supervisors, tracks });
    }
    const hafiz = await listHafizForSupervisor(actor.id);
    return Response.json({ canManage: false, hafiz, supervisors: [], tracks: [] });
  } catch (e) {
    return errorResponse(e);
  }
}

// POST /api/muddakir — مدير البرنامج/المنصّة ينفّذ مباشرة؛ الإداريّ يُنشئ طلباً معلّقاً (§٢).
// { action:"enroll", studentId, deliveryMode? } أو { action:"assign", studentId, supervisorId }.
export async function POST(req: Request) {
  try {
    const actor = await requireMuddakir(req, "view");
    if (!actor.caps.manage && !actor.caps.admin) throw aerr("actionManagerOrAdmin");
    const b = (await req.json()) as { action?: unknown; studentId?: unknown; supervisorId?: unknown; deliveryMode?: unknown; track?: unknown; mode?: unknown };
    if (typeof b.studentId !== "string") throw verr("hafizRequired");
    const studentId = b.studentId;

    if (b.action === "enroll") {
      const deliveryMode = b.deliveryMode === MuddakirDeliveryMode.REMOTE ? MuddakirDeliveryMode.REMOTE : MuddakirDeliveryMode.IN_PERSON;
      const track = typeof b.track === "number" && [1, 2, 3].includes(b.track) ? (b.track as 1 | 2 | 3) : undefined;
      const supervisorId = typeof b.supervisorId === "string" ? b.supervisorId : undefined;
      const r = await performOrRequest(actor, { type: MuddakirRequestType.ENROLL, payload: { studentId, deliveryMode, track, supervisorId }, studentId, direct: () => enrollInMuddakir({ studentId, actorId: actor.id, deliveryMode, track, supervisorId }) });
      return Response.json(r, { status: r.executed ? 201 : 202 });
    }
    if (b.action === "assign") {
      if (typeof b.supervisorId !== "string") throw verr("supervisorRequired");
      const supervisorId = b.supervisorId;
      // الإداريّ ينقل مباشرةً (§٢٢)، والإسناد الأوّل يبقى بطلب.
      if (actor.caps.admin && !actor.caps.manage && (await hasSupervisor(studentId))) return Response.json({ executed: true, result: await assignSupervisor({ studentId, supervisorId, actorId: actor.id }) }, { status: 201 });
      const r = await performOrRequest(actor, { type: MuddakirRequestType.ASSIGN_SUPERVISOR, payload: { studentId, supervisorId }, studentId, direct: () => assignSupervisor({ studentId, supervisorId, actorId: actor.id }) });
      return Response.json(r, { status: r.executed ? 201 : 202 });
    }
    // التعليق والإرجاع لمدير البرنامج وإدارة المنصّة وحدهم، لا بطلبٍ من الإداريّ.
    if (b.action === "pause" || b.action === "return") {
      if (!actor.caps.manage) throw aerr("notAuthorizedManageMuddakir");
      if (b.action === "pause") await pauseHafiz({ actorId: actor.id, studentId, reason: (b as { reason?: unknown }).reason });
      else await returnHafiz({ actorId: actor.id, studentId });
      return Response.json({ ok: true });
    }
    if (b.action === "mode") {
      const mode = b.mode === MuddakirMode.REVIEW_ONLY ? MuddakirMode.REVIEW_ONLY : MuddakirMode.ACTIVE;
      const r = await performOrRequest(actor, { type: MuddakirRequestType.SET_MODE, payload: { studentId, mode }, studentId, direct: () => setHafizMode({ studentId, mode }) });
      return Response.json(r, { status: r.executed ? 200 : 202 });
    }
    if (b.action === "set-position") {
      const page = typeof (b as { page?: unknown }).page === "number" ? ((b as { page?: unknown }).page as number) : undefined;
      if (!page) throw verr("invalidStartPage");
      const locked = await isPositionLocked(studentId);
      if (locked) {
        // بعد القفل: حتى المدير يمرّ بطلب PositionChangeRequest — لا تنفيذ مباشر
        if (!actor.caps.manage && !actor.caps.admin) throw aerr("actionManagerOrAdmin");
        const r = await createRequest({ actorUserId: actor.id, type: MuddakirRequestType.SET_START_POSITION, payload: { studentId, page }, studentId });
        return Response.json({ executed: false, requestId: r.id }, { status: 202 });
      }
      // قبل القفل: المدير مباشر، الإداريّ طلب، غيرهما محظور
      const r = await performOrRequest(actor, {
        type: MuddakirRequestType.SET_START_POSITION,
        payload: { studentId, page },
        studentId,
        direct: async () => { await setLegacyPosition({ studentId, page, actorId: actor.id }); },
      });
      return Response.json(r, { status: r.executed ? 200 : 202 });
    }
    if (b.action === "record-legacy-certs") {
      if (!actor.caps.manage) throw aerr("actionManagerOrAdmin");
      const stages = Array.isArray((b as { stages?: unknown }).stages) ? ((b as { stages?: unknown }).stages as number[]) : [];
      await recordLegacyStagesCert({ studentId, stages, actorId: actor.id });
      return Response.json({ ok: true });
    }
    if (b.action === "set-start-stage") {
      if (!actor.caps.manage) throw aerr("actionManagerOrAdmin");
      const stage = typeof (b as { stage?: unknown }).stage === "number" ? ((b as { stage?: unknown }).stage as number) : undefined;
      if (!stage) throw verr("invalidStartStage");
      await setHafizStartStage({ studentId, stage, actorId: actor.id });
      return Response.json({ ok: true });
    }
    if (b.action === "toggle-tilawa") {
      if (!actor.caps.manage) throw aerr("actionManagerOrAdmin");
      const enabled = typeof (b as { tilawaEnabled?: unknown }).tilawaEnabled === "boolean"
        ? ((b as { tilawaEnabled?: unknown }).tilawaEnabled as boolean)
        : false;
      await setHafizTilawa({ studentId, tilawaEnabled: enabled });
      return Response.json({ ok: true });
    }
    throw verr("actionRequiredEnrollAssign");
  } catch (e) {
    return errorResponse(e);
  }
}
