import "server-only";

import { Prisma, type Person } from "@prisma/client";
import { dropAccountLink } from "@/lib/accounts";
import { applyMarriage } from "@/lib/parent-marriages";
import { writeChangeLog } from "@/lib/changelog";
import { computeClanFromGraph, listClans, resolvePersonClan, listClansFoundedBy, toClanDto } from "@/lib/clan";
import { prisma } from "@/lib/db";
import { findAllKinshipPaths, findKinship } from "@/lib/kinship";
import { buildPersonTree } from "@/lib/tree";
import { clanLookup, PAGE_SIZE, searchScore, type SearchScope } from "@/lib/person-search";
import { indexGraph, type KinGraph } from "@/lib/graph";
import {
  fatherLabel,
  formatFio,
  maleLastName,
  nameFamily,
  nameTokens,
  nameVariants,
  normalizeName,
  type FamilyDTO,
  type Gender,
  type PersonDTO,
  type PersonInput,
  type RelationRole,
  type SearchHit,
} from "@/lib/names";

type PersonRecord = Person & { aliases?: { name: string }[] };

function toDto(person: PersonRecord): PersonDTO {
  return {
    id: person.id,
    lastName: person.lastName,
    firstName: person.firstName,
    patronymic: person.patronymic,
    gender: person.gender as Gender,
    birthYear: person.birthYear,
    deathYear: person.deathYear,
    birthDateText: person.birthDateText,
    deathDateText: person.deathDateText,
    isLiving: person.isLiving,
    sourceNote: person.sourceNote,
    lakName: person.lakName,
    description: person.description,
    aliases: (person.aliases ?? []).map((alias) => alias.name),
    claimedClanId: person.claimedClanId,
    inCensus1886: person.inCensus1886,
  };
}

function norms(input: PersonInput) {
  return {
    lastNameNorm: normalizeName(input.lastName),
    firstNameNorm: normalizeName(input.firstName),
    patronymicNorm: normalizeName(input.patronymic),
  };
}

function personScalarData(input: PersonInput) {
  return {
    lastName: input.lastName,
    firstName: input.firstName,
    patronymic: input.patronymic,
    gender: input.gender,
    birthYear: input.birthYear,
    deathYear: input.deathYear,
    birthDateText: input.birthDateText,
    deathDateText: input.deathDateText,
    ...(input.isLiving !== undefined ? { isLiving: input.isLiving } : {}),
    sourceNote: input.sourceNote,
    lakName: input.lakName,
    description: input.description,
    claimedClanId: input.claimedClanId,
    ...norms(input),
  };
}

function aliasCreates(input: PersonInput) {
  return input.aliases.map((name) => ({
    name,
    nameNorm: normalizeName(name),
  }));
}

async function assertClaimedClan(claimedClanId: string | null) {
  if (!claimedClanId) return;
  const clan = await prisma.clan.findUnique({ where: { id: claimedClanId } });
  if (!clan) throw new Error("Род не найден");
}

/** Кого человек видел среди совпадений и отметил: «это другой — тёзка или однофамилец». */
export function parseNamesakeIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item ?? "").trim())
    .filter(Boolean)
    .slice(0, 20);
}

export async function createPerson(
  input: PersonInput,
  meta: { namesakeOf?: string[] } = {},
): Promise<PersonDTO> {
  await assertClaimedClan(input.claimedClanId);
  const person = await prisma.$transaction(async (tx) => {
    const created = await tx.person.create({
      data: {
        ...personScalarData(input),
        inCensus1886: input.inCensus1886,
        aliases: { create: aliasCreates(input) },
      },
      include: { aliases: true },
    });
    await writeChangeLog(tx, {
      action: "person.create",
      personId: created.id,
      payload: {
        person: toDto(created),
        ...(meta.namesakeOf?.length ? { namesakeOf: meta.namesakeOf } : {}),
      },
    });
    return created;
  });
  return toDto(person);
}

export async function updatePerson(
  id: string,
  input: PersonInput,
): Promise<FamilyDTO> {
  const existing = await prisma.person.findUnique({
    where: { id },
    include: { aliases: true },
  });
  if (!existing) throw new Error("Человек не найден");
  await assertClaimedClan(input.claimedClanId);

  await prisma.$transaction(async (tx) => {
    await tx.personAlias.deleteMany({ where: { personId: id } });
    await tx.person.update({
      where: { id },
      data: {
        ...personScalarData(input),
        aliases: { create: aliasCreates(input) },
      },
    });
    await writeChangeLog(tx, {
      action: "person.update",
      personId: id,
      payload: { before: toDto(existing), after: input },
    });
  });

  const family = await getFamily(id);
  if (!family) throw new Error("Не удалось загрузить семью");
  return family;
}

/**
 * Удаление человека. Вызывается только владельцем напрямую или при
 * подтверждении заявки (lib/requests.ts). В журнал пишется полный снимок —
 * по нему человека можно восстановить (restorePerson).
 */
export async function deletePerson(
  id: string,
  meta: { requestId?: string; reason?: string } = {},
): Promise<void> {
  const person = await prisma.person.findUnique({
    where: { id },
    include: {
      aliases: true,
      asChild: true,
      asParent: true,
      marriagesA: true,
      marriagesB: true,
      foundedClans: true,
    },
  });
  if (!person) throw new Error("Человек не найден");

  await prisma.$transaction(async (tx) => {
    if (person.foundedClans.length > 0) {
      await tx.clan.updateMany({
        where: { founderId: id },
        data: { founderId: null },
      });
    }
    await writeChangeLog(tx, {
      action: "person.delete",
      personId: id,
      payload: {
        person: toDto(person),
        parentIds: person.asChild.map((link) => link.parentId),
        childIds: person.asParent.map((link) => link.childId),
        spouseIds: [
          ...person.marriagesA.map((marriage) => marriage.personBId),
          ...person.marriagesB.map((marriage) => marriage.personAId),
        ],
        foundedClans: person.foundedClans.map(toClanDto),
        ...(meta.requestId ? { requestId: meta.requestId } : {}),
        ...(meta.reason ? { reason: meta.reason } : {}),
      },
    });
    await tx.person.delete({ where: { id } });
  });
  dropAccountLink(id);
}

type DeletedSnapshot = {
  person: PersonDTO;
  parentIds?: string[];
  childIds?: string[];
  spouseIds?: string[];
  foundedClans?: Array<{ id: string }>;
};

/**
 * Вернуть удалённого человека по записи журнала: та же карточка (тот же id),
 * другие имена и связи с теми, кто ещё есть в древе.
 */
export async function restorePerson(logId: string): Promise<PersonDTO> {
  const entry = await prisma.changeLog.findUnique({ where: { id: logId } });
  if (!entry || entry.action !== "person.delete") {
    throw new Error("Это не запись об удалении");
  }
  const snapshot = JSON.parse(entry.payload) as DeletedSnapshot;
  const saved = snapshot.person;
  if (!saved?.id) throw new Error("В записи нет снимка человека");
  if (await prisma.person.findUnique({ where: { id: saved.id } })) {
    throw new Error("Этот человек уже есть в древе");
  }

  const relatives = new Set([
    ...(snapshot.parentIds ?? []),
    ...(snapshot.childIds ?? []),
    ...(snapshot.spouseIds ?? []),
  ]);
  const alive = new Set(
    (
      await prisma.person.findMany({
        where: { id: { in: [...relatives] } },
        select: { id: true },
      })
    ).map((row) => row.id),
  );

  const input = {
    lastName: saved.lastName,
    firstName: saved.firstName,
    patronymic: saved.patronymic,
    gender: saved.gender,
    birthYear: saved.birthYear,
    deathYear: saved.deathYear,
    birthDateText: saved.birthDateText,
    deathDateText: saved.deathDateText,
    isLiving: saved.isLiving,
    sourceNote: saved.sourceNote,
    lakName: saved.lakName,
    description: saved.description ?? "",
    aliases: saved.aliases ?? [],
    claimedClanId: saved.claimedClanId,
    inCensus1886: saved.inCensus1886 ?? false,
  } as PersonInput;

  const claimedOk = input.claimedClanId
    ? Boolean(await prisma.clan.findUnique({ where: { id: input.claimedClanId } }))
    : true;

  await prisma.$transaction(async (tx) => {
    await tx.person.create({
      data: {
        id: saved.id,
        ...personScalarData({ ...input, claimedClanId: claimedOk ? input.claimedClanId : null }),
        inCensus1886: input.inCensus1886,
        aliases: { create: aliasCreates(input) },
      },
    });
    for (const parentId of snapshot.parentIds ?? []) {
      if (alive.has(parentId)) {
        await tx.parentChild.create({ data: { parentId, childId: saved.id } });
      }
    }
    for (const childId of snapshot.childIds ?? []) {
      if (alive.has(childId)) {
        await tx.parentChild.create({ data: { parentId: saved.id, childId } });
      }
    }
    for (const spouseId of snapshot.spouseIds ?? []) {
      if (!alive.has(spouseId)) continue;
      const [personAId, personBId] = orderedPair(saved.id, spouseId);
      await tx.marriage.create({ data: { personAId, personBId } });
    }
    for (const clan of snapshot.foundedClans ?? []) {
      await tx.clan.updateMany({
        where: { id: clan.id, founderId: null },
        data: { founderId: saved.id },
      });
    }
    await writeChangeLog(tx, {
      action: "person.restore",
      personId: saved.id,
      payload: {
        fromLogId: logId,
        relinked: [...alive],
        missing: [...relatives].filter((id) => !alive.has(id)),
      },
    });
  });

  const person = await prisma.person.findUnique({
    where: { id: saved.id },
    include: { aliases: true },
  });
  return toDto(person!);
}

type HitOptions = {
  firstName?: string;
  query?: string;
  lastName?: string;
  patronymic?: string;
  nearId?: string;
  role?: RelationRole;
  limit?: number;
  /** Подбор при вводе родственника: совпадение фамилии и отчества поднимает выше. */
  match?: boolean;
};

const hitInclude = {
  aliases: true,
  asChild: { include: { parent: true } },
  asParent: { include: { child: true } },
} as const;

type HitRecord = Prisma.PersonGetPayload<{ include: typeof hitInclude }>;

/** Карточки-кандидаты с контекстом (отец, тухум, дети) в порядке вероятности. */
async function rankHits(people: HitRecord[], options: HitOptions): Promise<SearchHit[]> {
  const [clans, graph, near] = await Promise.all([
    listClans(),
    loadKinGraph(),
    options.nearId
      ? prisma.person.findUnique({ where: { id: options.nearId } })
      : null,
  ]);

  const nearClanId = near
    ? (computeClanFromGraph(graph, clans, near.id)?.id ?? near.claimedClanId)
    : null;
  const yearDelta =
    options.role === "father" || options.role === "mother"
      ? -28
      : options.role === "child"
        ? 28
        : options.role === "spouse"
          ? 0
          : null;

  const hits: SearchHit[] = people.map((person) => {
    const father =
      person.asChild.map((link) => link.parent).find((parent) => parent.gender === "male") ??
      null;
    const clan =
      computeClanFromGraph(graph, clans, person.id) ??
      (person.claimedClanId
        ? clans.find((item) => item.id === person.claimedClanId) ?? null
        : null);
    const childNames = person.asParent
      .map((link) => link.child.firstName)
      .filter(Boolean)
      .slice(0, 3);
    return {
      ...toDto(person),
      fatherLabel: fatherLabel(person.gender as Gender, father),
      clanName: clan?.name ?? null,
      childrenLabel: childNames.length ? childNames.join(", ") : null,
      sameClan: Boolean(nearClanId && clan?.id === nearClanId),
    };
  });

  const wantedFirst = nameFamily(options.firstName || options.query || "");
  const wantedLast = normalizeName(maleLastName(options.lastName ?? ""));
  const wantedPatronymic = normalizeName(options.patronymic ?? "");
  const score = (hit: SearchHit) => {
    let points = 0;
    if (hit.sameClan) points += 80;
    if (yearDelta !== null && near?.birthYear && hit.birthYear) {
      const diff = Math.abs(hit.birthYear - (near.birthYear + yearDelta));
      if (diff <= 8) points += 50;
      else if (diff <= 15) points += 25;
      else if (diff <= 25) points += 10;
      else points -= 10;
    }
    if (wantedFirst && nameFamily(hit.firstName) === wantedFirst) points += 30;
    if (options.match) {
      if (wantedLast && normalizeName(maleLastName(hit.lastName)) === wantedLast) points += 25;
      if (wantedPatronymic && normalizeName(hit.patronymic) === wantedPatronymic) points += 30;
    }
    return points;
  };
  hits.sort((left, right) => score(right) - score(left));

  return hits.slice(0, options.limit ?? 8);
}

export async function searchDirectory(query: string, scope: SearchScope, offset: number, exclude: string[]) {
  if (query.trim().length < 2) return { people: [], total: 0 };
  const [records, parentLinks, clans] = await Promise.all([
    prisma.person.findMany({ select: {
      id: true, lakName: true, firstName: true, lastName: true, patronymic: true, gender: true,
      birthYear: true, deathYear: true, birthDateText: true, deathDateText: true,
      isLiving: true, claimedClanId: true, inCensus1886: true, aliases: { select: { name: true } },
    }}),
    prisma.parentChild.findMany({ select: { parentId: true, childId: true } }),
    listClans(),
  ]);
  const people: PersonDTO[] = records.map(p => ({
    ...p, gender: p.gender as Gender, aliases: p.aliases.map(a => a.name), sourceNote: "", description: "",
  }));
  const graph = indexGraph({ people, parentLinks, marriages: [] });
  const clanFor = clanLookup(graph, clans);
  const score = searchScore(query, scope);
  const excluded = new Set(exclude);
  const matches = people.filter(p => !excluded.has(p.id)).map(person => {
    const clanName = clanFor(person)?.name ?? null;
    return { person, clanName, score: score(person, clanName ?? "") };
  }).filter(item => item.score >= 0);
  matches.sort((a,b) => b.score - a.score ||
    formatFio(a.person).localeCompare(formatFio(b.person), "ru") ||
    (a.person.birthYear ?? Infinity) - (b.person.birthYear ?? Infinity) ||
    a.person.id.localeCompare(b.person.id));
  const page: SearchHit[] = matches.slice(offset, offset + PAGE_SIZE).map(({person, clanName}) => {
    const parents = (graph.parentsOf.get(person.id) ?? []).map(id => graph.byId.get(id));
    const father = parents.find(p => p?.gender === "male");
    const mother = parents.find(p => p?.gender === "female");
    const children = (graph.childrenOf.get(person.id) ?? []).slice(0,3).map(id => graph.byId.get(id)?.firstName);
    return {
      ...person, clanName, sameClan: false,
      fatherLabel: [father && "отец — " + father.firstName, mother && "мать — " + mother.firstName].filter(Boolean).join(" · ") || null,
      childrenLabel: children.join(", ") || null,
    };
  });
  return { people: page, total: matches.length };
}

export async function searchPeople(options: {
  query?: string;
  lastName?: string;
  firstName?: string;
  patronymic?: string;
  gender?: Gender;
  excludeIds?: string[];
  nearId?: string;
  role?: RelationRole;
  limit?: number;
}): Promise<SearchHit[]> {
  const tokens = nameTokens(
    options.query,
    options.lastName,
    options.firstName,
    options.patronymic,
  );
  if (tokens.length === 0) return [];

  const people = await prisma.person.findMany({
    where: {
      AND: [
        ...tokens.map((token) => ({
          OR: nameVariants(token).flatMap((variant) => [
            { lastNameNorm: { startsWith: variant } },
            { firstNameNorm: { startsWith: variant } },
            { patronymicNorm: { startsWith: variant } },
            { aliases: { some: { nameNorm: { startsWith: variant } } } },
          ]),
        })),
        options.gender ? { gender: options.gender } : {},
        options.excludeIds?.length
          ? { id: { notIn: options.excludeIds } }
          : {},
      ],
    },
    include: hitInclude,
    take: 40,
  });

  return rankHits(people, options);
}

/**
 * Кандидаты, когда к человеку добавляют родственника. Ищем по имени (с его
 * вариантами: Магомед/Мухаммад), а фамилию и отчество не требуем: в селе
 * фамилия часто идёт от имени деда и у отца с сыном разная.
 */
export async function matchPeople(options: {
  firstName: string;
  lastName?: string;
  patronymic?: string;
  gender?: Gender;
  excludeIds?: string[];
  nearId?: string;
  role?: RelationRole;
}): Promise<SearchHit[]> {
  const first = normalizeName(options.firstName);
  if (first.length < 2) return [];
  const variants = [...new Set([first, ...nameVariants(first)])];

  const people = await prisma.person.findMany({
    where: {
      AND: [
        {
          OR: variants.flatMap((variant) => [
            { firstNameNorm: { startsWith: variant } },
            { aliases: { some: { nameNorm: { startsWith: variant } } } },
          ]),
        },
        options.gender ? { gender: options.gender } : {},
        options.excludeIds?.length ? { id: { notIn: options.excludeIds } } : {},
      ],
    },
    include: hitInclude,
    take: 60,
  });

  // Ребёнком можно выбрать только того, у кого ещё нет родителя этого пола.
  const near =
    options.role === "child" && options.nearId
      ? await prisma.person.findUnique({ where: { id: options.nearId } })
      : null;
  const usable = near
    ? people.filter(
        (person) =>
          person.asChild.length < 2 &&
          !person.asChild.some((link) => link.parent.gender === near.gender),
      )
    : people;

  return rankHits(usable, { ...options, match: true, limit: 6 });
}

export async function listCensusPeople(): Promise<PersonDTO[]> {
  const people = await prisma.person.findMany({
    where: { inCensus1886: true },
    include: { aliases: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { patronymic: "asc" }],
  });
  return people.map(toDto);
}

export async function markPersonInCensus1886(id: string): Promise<PersonDTO> {
  const existing = await prisma.person.findUnique({
    where: { id },
    include: { aliases: true },
  });
  if (!existing) throw new Error("Человек не найден");
  if (existing.inCensus1886) return toDto(existing);

  const person = await prisma.$transaction(async (tx) => {
    const updated = await tx.person.update({
      where: { id },
      data: { inCensus1886: true },
      include: { aliases: true },
    });
    await writeChangeLog(tx, {
      action: "person.census",
      personId: id,
      payload: { inCensus1886: true },
    });
    return updated;
  });
  return toDto(person);
}

export async function listRecentPeople(limit = 20): Promise<PersonDTO[]> {
  const people = await prisma.person.findMany({
    include: { aliases: true },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return people.map(toDto);
}

export async function getFamily(id: string): Promise<FamilyDTO | null> {
  const person = await prisma.person.findUnique({
    where: { id },
    include: {
      aliases: true,
      asChild: { include: { parent: { include: { aliases: true } } } },
      asParent: { include: { child: { include: { aliases: true } } } },
      marriagesA: { include: { personB: { include: { aliases: true } } } },
      marriagesB: { include: { personA: { include: { aliases: true } } } },
    },
  });
  if (!person) return null;

  const parents = person.asChild.map((link) => link.parent);
  const father = parents.find((parent) => parent.gender === "male") ?? null;
  const mother = parents.find((parent) => parent.gender === "female") ?? null;
  const spouses = [
    ...person.marriagesA.map((marriage) => marriage.personB),
    ...person.marriagesB.map((marriage) => marriage.personA),
  ];
  const children = person.asParent.map((link) => link.child);

  const parentIds = parents.map((parent) => parent.id);
  const siblingLinks =
    parentIds.length === 0
      ? []
      : await prisma.parentChild.findMany({
          where: {
            parentId: { in: parentIds },
            childId: { not: person.id },
          },
          include: { child: { include: { aliases: true } } },
        });

  const siblings: PersonRecord[] = [];
  const seen = new Set<string>();
  for (const link of siblingLinks) {
    if (seen.has(link.child.id)) continue;
    seen.add(link.child.id);
    siblings.push(link.child);
  }

  const [clan, foundedClans] = await Promise.all([
    resolvePersonClan(person.id, person.claimedClanId),
    listClansFoundedBy(person.id),
  ]);

  return {
    person: toDto(person),
    father: father ? toDto(father) : null,
    mother: mother ? toDto(mother) : null,
    spouses: spouses.map(toDto),
    children: children.map(toDto),
    siblings: siblings.map(toDto),
    clan,
    foundedClans,
  };
}

function orderedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

async function attachParent(tx: Prisma.TransactionClient, parent: Person, childId: string, sourceNote: string) {
  if (parent.id === childId) throw new Error("Человек не может быть своим родителем");
  const links = await tx.parentChild.findMany({ where: { childId }, include: { parent: true } });
  if (links.some(link => link.parentId === parent.id)) return false;
  if (links.length >= 2 || links.some(link => link.parent.gender === parent.gender)) {
    throw new Error(parent.gender === "male" ? "Уже указан другой отец" : "Уже указана другая мать");
  }
  const ancestors = await tx.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE ancestors(id) AS (
      SELECT parentId FROM ParentChild WHERE childId = ${parent.id}
      UNION
      SELECT p.parentId FROM ParentChild p JOIN ancestors a ON p.childId = a.id
    ) SELECT id FROM ancestors WHERE id = ${childId} LIMIT 1`;
  if (ancestors.length) throw new Error("Нельзя указать потомка в качестве родителя");
  await tx.parentChild.create({ data: { parentId: parent.id, childId, sourceNote } });
  return true;
}

export async function addRelation(options: {
  personId: string;
  role: RelationRole;
  existingPersonId?: string;
  newPerson?: PersonInput;
  marriageWith?: string;
  markMarried?: boolean;
  siblingOfId?: string;
  secondParentId?: string;
  newParent?: PersonInput;
  sourceNote?: string;
  namesakeOf?: string[];
}): Promise<FamilyDTO & { linkedId: string; selectedParent: PersonDTO | null }> {
  if (options.secondParentId && options.newParent) throw new Error("Выберите одного второго родителя");
  if ((options.secondParentId || options.newParent) && options.role !== "child") {
    throw new Error("Второй родитель указывается при добавлении ребёнка");
  }
  if (options.newParent) await assertClaimedClan(options.newParent.claimedClanId);
  const person = await prisma.person.findUnique({
    where: { id: options.personId },
    include: {
      asChild: { include: { parent: true } },
    },
  });
  if (!person) throw new Error("Человек не найден");

  if (options.newPerson) {
    await assertClaimedClan(options.newPerson.claimedClanId);
  }

  const existingRelative = options.existingPersonId
    ? await prisma.person.findUnique({ where: { id: options.existingPersonId } })
    : null;
  if (options.existingPersonId && !existingRelative) {
    throw new Error("Человек не найден");
  }
  if (!existingRelative && !options.newPerson) {
    throw new Error("Укажите родственника");
  }

  const relativeGender = (existingRelative?.gender ?? options.newPerson?.gender) as
    | Gender
    | undefined;
  if (existingRelative?.id === person.id) {
    throw new Error("Нельзя связать человека с самим собой");
  }

  if (options.role === "father" || options.role === "mother") {
    const expected: Gender = options.role === "father" ? "male" : "female";
    if (relativeGender !== expected) {
      throw new Error(
        options.role === "father"
          ? "Отец должен быть мужчиной"
          : "Мать должна быть женщиной",
      );
    }
    const parents = person.asChild.map((link) => link.parent);
    if (parents.some((parent) => parent.gender === expected)) {
      throw new Error(
        options.role === "father" ? "Отец уже указан" : "Мать уже указана",
      );
    }
  } else if (options.role === "spouse" && existingRelative) {
    const [personAId, personBId] = orderedPair(person.id, existingRelative.id);
    const marriage = await prisma.marriage.findUnique({
      where: { personAId_personBId: { personAId, personBId } },
    });
    if (marriage) throw new Error("Супруги уже связаны");
  }

  const sourceNote = options.sourceNote ?? "";

  let linked;
  try {
    linked = await prisma.$transaction(async (tx) => {
      const second = options.newParent
        ? await tx.person.create({ data: {
            ...personScalarData(options.newParent),
            aliases: { create: aliasCreates(options.newParent) },
          }, include: { aliases: true } })
        : options.secondParentId
          ? await tx.person.findUnique({ where: { id: options.secondParentId }, include: { aliases: true } })
          : null;
      if (options.secondParentId && !second) throw new Error("Второй родитель не найден");
      if (second && second.gender === person.gender) throw new Error("Проверьте пол второго родителя");
      const relative =
        existingRelative ??
        (await tx.person.create({
          data: {
            ...personScalarData(options.newPerson!),
            aliases: { create: aliasCreates(options.newPerson!) },
          },
        }));

      if (options.role === "father" || options.role === "mother") {
        if (!await attachParent(tx, relative, person.id, sourceNote)) throw new Error("Родитель уже указан");
      } else if (options.role === "child") {
        if (options.siblingOfId) {
          if (options.siblingOfId === relative.id) throw new Error("Выберите другого человека");
          const original = await tx.parentChild.findMany({ where: { childId: options.siblingOfId } });
          const shared = new Set(original.map(link => link.parentId));
          if (!shared.has(person.id) || (second && !shared.has(second.id))) {
            throw new Error("Обновите карточку и проверьте общих родителей");
          }
          if (!second && existingRelative) {
            const current = await tx.parentChild.findMany({ where: { childId: relative.id } });
            if (current.some(link => link.parentId !== person.id && shared.has(link.parentId))) {
              throw new Error("Уже есть другой общий родитель. Выберите обоих родителей.");
            }
          }
        }
        const firstAdded = await attachParent(tx, person, relative.id, sourceNote);
        const secondAdded = second && await attachParent(tx, second, relative.id, sourceNote);
        if (!firstAdded && !secondAdded) throw new Error("Этот ребёнок уже указан");
      } else {
        const [personAId, personBId] = orderedPair(person.id, relative.id);
        await tx.marriage.create({ data: { personAId, personBId, sourceNote } });
      }

      if (options.marriageWith && options.role !== "spouse") {
        const child = options.role === "child";
        const expected = options.marriageWith === "new" && options.newParent ? second!.id : options.marriageWith;
        await applyMarriage(tx, child ? relative.id : person.id, child ? person.id : relative.id,
          expected, options.markMarried === true);
      }

      await writeChangeLog(tx, {
        action: "relation.add",
        personId: person.id,
        payload: {
          role: options.role,
          relativeId: relative.id,
          ...(second ? { secondParentId: second.id, parentCreated: !!options.newParent } : {}),
          created: !existingRelative,
          ...(!existingRelative && options.namesakeOf?.length
            ? { namesakeOf: options.namesakeOf }
            : {}),
        },
      });
      return { linkedId: relative.id, selectedParent: second ? toDto(second) : null };
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new Error("Такая родственная связь уже есть");
    }
    throw error;
  }

  const family = await getFamily(person.id);
  if (!family) throw new Error("Не удалось загрузить семью");
  return { ...family, ...linked };
}

export async function unlinkRelation(options: {
  personId: string;
  role: RelationRole;
  relativeId: string;
}): Promise<FamilyDTO> {
  const person = await prisma.person.findUnique({ where: { id: options.personId } });
  if (!person) throw new Error("Человек не найден");
  if (!options.relativeId) throw new Error("Не указан родственник");
  if (options.relativeId === options.personId) {
    throw new Error("Нельзя отвязать человека от самого себя");
  }

  await prisma.$transaction(async (tx) => {
    let removed = 0;
    if (options.role === "father" || options.role === "mother") {
      const result = await tx.parentChild.deleteMany({
        where: { parentId: options.relativeId, childId: options.personId },
      });
      removed = result.count;
    } else if (options.role === "child") {
      const result = await tx.parentChild.deleteMany({
        where: { parentId: options.personId, childId: options.relativeId },
      });
      removed = result.count;
    } else {
      const [personAId, personBId] = orderedPair(
        options.personId,
        options.relativeId,
      );
      const result = await tx.marriage.deleteMany({
        where: { personAId, personBId },
      });
      removed = result.count;
    }
    if (removed === 0) {
      throw new Error("Такой связи нет");
    }
    await writeChangeLog(tx, {
      action: "relation.unlink",
      personId: options.personId,
      payload: { role: options.role, relativeId: options.relativeId },
    });
  });

  const family = await getFamily(options.personId);
  if (!family) throw new Error("Не удалось загрузить семью");
  return family;
}

export async function loadKinGraph(): Promise<KinGraph> {
  const [people, parentLinks, marriages] = await Promise.all([
    prisma.person.findMany({ include: { aliases: true } }),
    prisma.parentChild.findMany({
      select: { parentId: true, childId: true },
    }),
    prisma.marriage.findMany({
      select: { personAId: true, personBId: true },
    }),
  ]);
  return {
    people: people.map(toDto),
    parentLinks,
    marriages,
  };
}

export async function getKinship(fromId: string, toId: string) {
  const graph = await loadKinGraph();
  const primary = findKinship(graph, fromId, toId);
  if ("error" in primary) return primary;
  const multi = findAllKinshipPaths(graph, fromId, toId);
  return {
    ...primary,
    alternates: "error" in multi ? [] : multi.alternates,
  };
}

export async function getPersonTree(id: string) {
  return buildPersonTree(await loadKinGraph(), id);
}

export function parseRelationRole(value: unknown): RelationRole {
  if (
    value === "father" ||
    value === "mother" ||
    value === "spouse" ||
    value === "child"
  ) {
    return value;
  }
  throw new Error("Неизвестный тип родства");
}
