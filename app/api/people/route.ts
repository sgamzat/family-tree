import { requireEditor, requireViewer } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { parseGender, parsePersonInput } from "@/lib/names";
import {
  createPerson,
  listRecentPeople,
  matchPeople,
  parseNamesakeIds,
  parseRelationRole,
  searchPeople,
  searchDirectory,
} from "@/lib/people";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireViewer();
    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q") ?? "";
    const lastName = searchParams.get("lastName") ?? "";
    const firstName = searchParams.get("firstName") ?? "";
    const patronymic = searchParams.get("patronymic") ?? "";
    const genderParam = searchParams.get("gender");
    const exclude = searchParams.getAll("exclude");
    const recent = searchParams.get("recent") === "1";
    const nearId = searchParams.get("near") ?? "";
    const roleParam = searchParams.get("role") ?? "";

    if (recent && !query && !lastName && !firstName && !patronymic) {
      const people = await listRecentPeople();
      return Response.json({ people });
    }

    const gender = genderParam ? parseGender(genderParam) : undefined;
    if (searchParams.get("match") === "1") {
      const people = await matchPeople({
        firstName,
        lastName,
        patronymic,
        gender,
        excludeIds: exclude.filter(Boolean),
        nearId: nearId || undefined,
        role: roleParam ? parseRelationRole(roleParam) : undefined,
      });
      return Response.json({ people });
    }
    if (query && !lastName && !firstName && !patronymic && !gender && !nearId && !roleParam) {
      const scope = searchParams.get("scope");
      const offset = Number(searchParams.get("offset"));
      return Response.json(await searchDirectory(query.slice(0, 120),
        scope === "surname" || scope === "clan" ? scope : "all",
        Number.isSafeInteger(offset) && offset > 0 ? offset : 0, exclude));
    }
    const people = await searchPeople({
      query,
      lastName,
      firstName,
      patronymic,
      gender,
      excludeIds: exclude.filter(Boolean),
      nearId: nearId || undefined,
      role: roleParam ? parseRelationRole(roleParam) : undefined,
    });
    return Response.json({ people });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    await requireEditor();
    const body = (await request.json()) as Record<string, unknown>;
    const person = await createPerson(parsePersonInput(body), {
      namesakeOf: parseNamesakeIds(body.namesakeOf),
    });
    return Response.json({ person }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
