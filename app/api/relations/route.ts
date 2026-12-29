import { requireEditor, requireKeeper } from "@/lib/auth";
import { marriagePreview } from "@/lib/parent-marriages";
import { jsonError } from "@/lib/http";
import { parsePersonInput } from "@/lib/names";
import {
  addRelation,
  parseNamesakeIds,
  parseRelationRole,
  unlinkRelation,
} from "@/lib/people";

export const dynamic = "force-dynamic";

function relationArgs(source: Record<string, unknown> | URLSearchParams) {
  const read = (key: string) => {
    if (source instanceof URLSearchParams) return source.get(key) ?? "";
    return String(source[key] ?? "").trim();
  };
  const personId = read("personId").trim();
  const relativeId = read("relativeId").trim();
  if (!personId) throw new Error("Не указан человек");
  return {
    personId,
    relativeId,
    role: parseRelationRole(read("role")),
  };
}

export async function GET(request: Request) {
  try {
    await requireEditor();
    const params = new URL(request.url).searchParams;
    const { personId, role, relativeId } = relationArgs(params);
    const preview = await marriagePreview(personId, role, relativeId, params.get("second") ?? "", params.get("newParent") === "1");
    return Response.json({ preview });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireEditor();
    const body = (await request.json()) as Record<string, unknown>;
    const personId = String(body.personId ?? "").trim();
    if (!personId) throw new Error("Не указан человек");

    const existingPersonId = body.existingPersonId
      ? String(body.existingPersonId)
      : undefined;
    const newPerson = body.newPerson
      ? parsePersonInput(body.newPerson as Record<string, unknown>)
      : undefined;

    const family = await addRelation({
      personId,
      role: parseRelationRole(body.role),
      existingPersonId,
      marriageWith: String(body.marriageWith ?? "").trim() || undefined,
      markMarried: body.markMarried === true,
      siblingOfId: String(body.siblingOfId ?? "").trim() || undefined,
      secondParentId: String(body.secondParentId ?? "").trim() || undefined,
      newParent: body.newParent ? parsePersonInput(body.newParent as Record<string, unknown>) : undefined,
      newPerson,
      sourceNote: String(body.sourceNote ?? "").trim(),
      namesakeOf: parseNamesakeIds(body.namesakeOf),
    });
    return Response.json(family);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("Unique constraint")) {
      return jsonError(new Error("Такая родственная связь уже есть"));
    }
    return jsonError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    await requireKeeper();
    const { searchParams } = new URL(request.url);
    const { personId, role, relativeId } = relationArgs(searchParams);
    if (!relativeId) throw new Error("Не указан родственник");
    const family = await unlinkRelation({ personId, role, relativeId });
    return Response.json(family);
  } catch (error) {
    return jsonError(error);
  }
}
