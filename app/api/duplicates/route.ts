import { prisma } from "@/lib/db";
import { requireViewer, requireKeeper, requireOwner } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { findDuplicatePairs, mergePeople, undoMerge } from "@/lib/duplicates";
import { createRequest } from "@/lib/requests";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireKeeper();
    const history = user.role === "owner" ? await prisma.mergeSnapshot.findMany({
      where: { undoneAt: null }, orderBy: { createdAt: "desc" },
      select: { id: true, title: true, createdAt: true },
    }) : [];
    const pairs = await findDuplicatePairs();
    return Response.json({ pairs, history });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireViewer();
    const body = (await request.json()) as Record<string, unknown>;
    if (body.action === "undo") {
      await requireOwner();
      await undoMerge(String(body.id));
      return Response.json({ ok: true });
    }
    const keepId = String(body.keepId ?? "").trim();
    const dropId = String(body.dropId ?? "").trim();
    if (!keepId || !dropId || keepId === dropId) throw new Error("Укажите две разные карточки");
    if (body.action === "distinct") {
      await requireOwner();
      const [firstId, secondId] = [keepId, dropId].sort();
      await prisma.distinctPair.upsert({ where: { firstId_secondId: { firstId, secondId } },
        create: { firstId, secondId }, update: {} });
      return Response.json({ ok: true });
    }
    if (body.action && body.action !== "merge") throw new Error("Неизвестное действие");
    if (user.role === "owner") {
      const person = await mergePeople(keepId, dropId);
      return Response.json({ person });
    }
    const pending = await createRequest(user, {
      kind: "person.merge",
      personId: dropId,
      keepId,
      reason: String(body.reason ?? ""),
    });
    return Response.json({ pending: true, requestId: pending.id }, { status: 202 });
  } catch (error) {
    return jsonError(error);
  }
}
