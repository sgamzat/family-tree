import "server-only";

import { writeChangeLog } from "@/lib/changelog";

import type { Prisma } from "@prisma/client";
import { findAccountByPerson } from "@/lib/accounts";
import { prisma } from "@/lib/db";
import {
  formatFio,
  nameFamily,
  normalizeName,
  type PersonDTO,
  type SearchHit,
} from "@/lib/names";

export type DuplicatePair = {
  a: SearchHit;
  b: SearchHit;
  reasons: string[];
};

type Years = Pick<PersonDTO, "birthYear" | "birthDateText" | "deathYear">;

function yearsMatch(a: Years, b: Years) {
  if (a.birthYear && b.birthYear) {
    const approximate = [a,b].some(p => /около|примерно|приблиз|≈|~|ориентир/iu.test(p.birthDateText));
    return Math.abs(a.birthYear - b.birthYear) <= (approximate ? 5 : 0);
  }
  return !(a.deathYear && b.birthYear && a.deathYear < b.birthYear ||
           b.deathYear && a.birthYear && b.deathYear < a.birthYear);
}

function asHit(
  person: PersonDTO & {
    fatherName?: string | null;
    childNames?: string[];
    clanName?: string | null;
  },
): SearchHit {
  return {
    ...person,
    fatherLabel: person.fatherName
      ? `${person.gender === "male" ? "сын" : "дочь"} ${person.fatherName}`
      : null,
    clanName: person.clanName ?? null,
    childrenLabel: person.childNames?.length
      ? person.childNames.slice(0, 3).join(", ")
      : null,
    sameClan: false,
  };
}

export async function findDuplicatePairs(limit = Infinity): Promise<DuplicatePair[]> {
  const people = await prisma.person.findMany({
    include: {
      aliases: true,
      asChild: { include: { parent: true } },
      asParent: { include: { child: true } },
    },
  });

  type Row = {
    dto: PersonDTO;
    fatherName: string;
    fatherFamily: string;
    nameFamily: string;
    childNames: string[];
  };

  const rows: Row[] = people.map((person) => {
    const father =
      person.asChild.map((link) => link.parent).find((parent) => parent.gender === "male") ??
      null;
    return {
      dto: {
        id: person.id,
        lastName: person.lastName,
        firstName: person.firstName,
        patronymic: person.patronymic,
        gender: person.gender as PersonDTO["gender"],
        birthYear: person.birthYear,
        deathYear: person.deathYear,
        birthDateText: person.birthDateText,
        deathDateText: person.deathDateText,
        isLiving: person.isLiving,
        sourceNote: person.sourceNote,
        lakName: person.lakName,
        description: person.description,
        aliases: person.aliases.map((alias) => alias.name),
        claimedClanId: person.claimedClanId,
        inCensus1886: person.inCensus1886,
      },
      fatherName: father?.firstName ?? "",
      fatherFamily: father ? nameFamily(father.firstName) : "",
      nameFamily: nameFamily(person.firstName),
      childNames: person.asParent.map((link) => link.child.firstName).filter(Boolean),
    };
  });

  const groups = new Map<string, Row[]>();
  for (const row of rows) {

    const key = `${row.nameFamily}|${row.dto.gender}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  const ignored = new Set((await prisma.distinctPair.findMany()).map(p => p.firstId + ":" + p.secondId));
  const pairs: DuplicatePair[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i];
        const b = list[j];
        if (!yearsMatch(a.dto,b.dto) || ignored.has([a.dto.id,b.dto.id].sort().join(":"))) continue;
        const father = a.fatherFamily && a.fatherFamily === b.fatherFamily;
        const patronymic = a.dto.patronymic && normalizeName(a.dto.patronymic) === normalizeName(b.dto.patronymic);
        const lak = a.dto.lakName && a.dto.lakName === b.dto.lakName;
        if (!father && !patronymic && !lak && !(a.dto.birthYear && b.dto.birthYear)) continue;
        const reasons = [`имя ${a.dto.firstName} / ${b.dto.firstName}`];
        if (father) reasons.push(`имя отца — ${a.fatherName}`);
        if (patronymic) reasons.push("совпадает отчество");
        if (lak) reasons.push("совпадает имя на лакском");
        else if (a.dto.lakName && b.dto.lakName) reasons.push("разные имена на лакском");
        if (a.dto.birthYear && b.dto.birthYear) {
          reasons.push(`годы ${a.dto.birthYear} и ${b.dto.birthYear}`);
        }
        pairs.push({
          a: asHit({
            ...a.dto,
            fatherName: a.fatherName,
            childNames: a.childNames,
          }),
          b: asHit({
            ...b.dto,
            fatherName: b.fatherName,
            childNames: b.childNames,
          }),
          reasons,
        });
      }
    }
  }

  return pairs.slice(0, limit);
}

/** Два описания одного человека не теряем: если разные — оставляем оба. */
function mergeText(keep: string, drop: string): string {
  const a = keep.trim();
  const b = drop.trim();
  if (!a || a === b || a.includes(b)) return a || b;
  if (!b || b.includes(a)) return b || a;
  return `${a}\n\n${b}`;
}

async function snapshot(tx: Prisma.TransactionClient, id: string) {
  const { aliases, asChild, asParent, marriagesA, marriagesB, foundedClans, ...person } =
    await tx.person.findUniqueOrThrow({ where: { id }, include: {
      aliases: { orderBy: { id: "asc" } },
      asChild: { orderBy: { id: "asc" } },
      asParent: { orderBy: { id: "asc" } },
      marriagesA: { orderBy: { id: "asc" } },
      marriagesB: { orderBy: { id: "asc" } },
      foundedClans: { select: { id: true }, orderBy: { id: "asc" } },
    } });
  return { person, links: { aliases, asChild, asParent, marriagesA, marriagesB, foundedClans } };
}

type Snapshot = Awaited<ReturnType<typeof snapshot>>;

export async function undoMerge(id: string) {
  return prisma.$transaction(async tx => {
    const row = await tx.mergeSnapshot.findUnique({ where: { id } });
    if (!row || row.undoneAt) throw new Error("Объединение уже отменено или не найдено");
    const { before, removed, after }: Record<string, Snapshot> = JSON.parse(row.data);
    const current = await snapshot(tx, row.keepId);
    // Редактор пересоздаёт строки псевдонимов даже при правке одной биографии.
    const comparable = ({ aliases, ...links }: Snapshot["links"]) =>
      JSON.stringify({ ...links, aliases: aliases.map(a => a.name).sort() });
    if (comparable(current.links) !== comparable(after.links) ||
        current.person.gender !== after.person.gender) {
      throw new Error("Связи или имена изменились после объединения. Нужна ручная сверка.");
    }
    const patch: Record<string, unknown> = {};
    for (const key of Object.keys(after.person) as (keyof Snapshot["person"])[]) {
      if (before.person[key] === after.person[key]) continue;
      if (current.person[key] !== after.person[key]) {
        throw new Error("После объединения изменились те же поля. Нужна ручная сверка.");
      }
      patch[key] = before.person[key];
    }
    const restored = { ...current.person, ...patch };
    if (restored.birthYear && restored.deathYear && restored.birthYear > restored.deathYear)
      throw new Error("Сначала проверьте годы жизни");
    const personId = row.keepId;
    await tx.personAlias.deleteMany({ where: { personId } });
    await tx.parentChild.deleteMany({ where: { OR: [{ parentId: personId }, { childId: personId }] } });
    await tx.marriage.deleteMany({ where: { OR: [{ personAId: personId }, { personBId: personId }] } });
    await tx.person.update({ where: { id: personId }, data: patch });
    await tx.person.create({ data: removed.person });
    for (const { links } of [before, removed]) {
      await tx.personAlias.createMany({ data: links.aliases });
      await tx.parentChild.createMany({ data: [...links.asChild, ...links.asParent] });
      await tx.marriage.createMany({ data: [...links.marriagesA, ...links.marriagesB] });
    }
    for (const clan of removed.links.foundedClans)
      await tx.clan.update({ where: { id: clan.id }, data: { founderId: row.dropId } });
    await tx.mergeSnapshot.update({ where: { id }, data: { undoneAt: new Date() } });
    await writeChangeLog(tx, { action: "person.unmerge", personId, payload: { id, dropId: row.dropId } });
  });
}

export async function mergePeople(keepId: string, dropId: string): Promise<PersonDTO> {
  if (!keepId || !dropId) throw new Error("Укажите двух людей");
  if (keepId === dropId) throw new Error("Нельзя слить человека с самим собой");

  await prisma.$transaction(async tx => {
    const before = await snapshot(tx, keepId);
    const removed = await snapshot(tx, dropId);
    const keep = { ...before.person, ...before.links };
    const drop = { ...removed.person, ...removed.links };
    if (findAccountByPerson(dropId)) throw new Error("Сохраните карточку с привязанным аккаунтом. Если аккаунтов два, сначала проверьте привязки.");
    if (keep.gender !== drop.gender) throw new Error("Разный пол в карточках");
    if (keep.lakName && drop.lakName && keep.lakName !== drop.lakName)
      throw new Error("Сначала уточните разные имена на лакском языке");
    if ([...keep.marriagesA, ...keep.marriagesB].some(m => [m.personAId,m.personBId].includes(dropId)))
      throw new Error("Нельзя объединить супругов");
    const parents = await tx.person.findMany({ where: {
      id: { in: [...keep.asChild,...drop.asChild].map(l => l.parentId) }
    } });
    for (const gender of ["male","female"]) {
      if (parents.filter(p => p.gender === gender).length > 1)
        throw new Error(gender === "male" ? "Указаны разные отцы" : "Указаны разные матери");
    }
    const related = await tx.$queryRaw<{id:string}[]>`
      WITH RECURSIVE ancestors(start,id) AS (
        SELECT childId,parentId FROM ParentChild WHERE childId IN (${keepId},${dropId})
        UNION SELECT a.start,p.parentId FROM ParentChild p JOIN ancestors a ON p.childId=a.id
      ) SELECT id FROM ancestors WHERE id IN (${keepId},${dropId}) LIMIT 1`;
    if (related.length) throw new Error("Нельзя объединить предка и потомка");
    const born = keep.birthYear ?? drop.birthYear;
    const died = keep.deathYear ?? drop.deathYear;
    if (!yearsMatch(keep, drop))
      throw new Error("Сначала уточните годы рождения в обеих карточках");
    if (born && died && born > died) throw new Error("Проверьте годы жизни");
    if (keep.claimedClanId && drop.claimedClanId && keep.claimedClanId !== drop.claimedClanId)
      throw new Error("Указаны разные тухумы");
    if (keep.deathYear && drop.deathYear && keep.deathYear !== drop.deathYear)
      throw new Error("Сначала уточните год смерти");
    const [firstId,secondId] = [keepId,dropId].sort();
    if (await tx.distinctPair.findUnique({where:{firstId_secondId:{firstId,secondId}}}))
      throw new Error("Эти люди отмечены как разные");

    const aliasNames = new Set(
      keep.aliases.map((alias) => alias.nameNorm),
    );
    const extraAliases: string[] = [];
    for (const name of [
      drop.firstName,
      drop.lastName,
      drop.patronymic,
      ...drop.aliases.map((alias) => alias.name),
    ]) {
      const trimmed = name.trim();
      if (!trimmed) continue;
      const key = normalizeName(trimmed);
      if (aliasNames.has(key)) continue;
      if (normalizeName(keep.firstName) === key) continue;
      if (normalizeName(keep.lastName) === key) continue;
      aliasNames.add(key);
      extraAliases.push(trimmed);
    }

    for (const link of drop.asChild) {
      const already = await tx.parentChild.findUnique({
        where: {
          parentId_childId: { parentId: link.parentId, childId: keepId },
        },
      });
      if (already) {
        await tx.parentChild.update({ where: { id: already.id }, data: {
          sourceNote: mergeText(already.sourceNote, link.sourceNote),
        } });
        await tx.parentChild.delete({ where: { id: link.id } });
        continue;
      }
      await tx.parentChild.update({
        where: { id: link.id },
        data: { childId: keepId },
      });
    }

    for (const link of drop.asParent) {
      if (link.childId === keepId) {
        await tx.parentChild.delete({ where: { id: link.id } });
        continue;
      }
      const already = await tx.parentChild.findUnique({
        where: {
          parentId_childId: { parentId: keepId, childId: link.childId },
        },
      });
      if (already) {
        await tx.parentChild.update({ where: { id: already.id }, data: {
          sourceNote: mergeText(already.sourceNote, link.sourceNote),
        } });
        await tx.parentChild.delete({ where: { id: link.id } });
        continue;
      }
      await tx.parentChild.update({
        where: { id: link.id },
        data: { parentId: keepId },
      });
    }

    for (const m of [...drop.marriagesA, ...drop.marriagesB]) {
      const spouse = m.personAId === dropId ? m.personBId : m.personAId;
      const [personAId,personBId] = [keepId, spouse].sort();
      const existing = [...keep.marriagesA,...keep.marriagesB].find(x =>
        x.personAId === spouse || x.personBId === spouse);
      if (existing) {
        await tx.marriage.update({ where: { id: existing.id }, data: {
          sourceNote: mergeText(existing.sourceNote, m.sourceNote),
        } });
        await tx.marriage.delete({ where: { id: m.id } });
      } else {
        await tx.marriage.update({ where: { id: m.id }, data: { personAId,personBId } });
      }
    }

    if (drop.foundedClans.length > 0) {
      await tx.clan.updateMany({
        where: { founderId: dropId },
        data: { founderId: keepId },
      });
    }

    if (extraAliases.length > 0) {
      await tx.personAlias.createMany({
        data: extraAliases.map((name) => ({
          personId: keepId,
          name,
          nameNorm: normalizeName(name),
        })),
      });
    }

    await tx.person.update({
      where: { id: keepId },
      data: {
        lastName: keep.lastName || drop.lastName,
        patronymic: keep.patronymic || drop.patronymic,
        birthYear: keep.birthYear ?? drop.birthYear,
        deathYear: keep.deathYear ?? drop.deathYear,
        birthDateText: keep.birthYear ? keep.birthDateText : drop.birthDateText || keep.birthDateText,
        deathDateText: keep.deathDateText || drop.deathDateText,
        isLiving: keep.isLiving ?? drop.isLiving,
        sourceNote: mergeText(keep.sourceNote, drop.sourceNote),
        lakName: keep.lakName || drop.lakName,
        description: mergeText(keep.description, drop.description),
        claimedClanId: keep.claimedClanId ?? drop.claimedClanId,
        inCensus1886: keep.inCensus1886 || drop.inCensus1886,
        lastNameNorm: normalizeName(keep.lastName || drop.lastName),
        patronymicNorm: normalizeName(keep.patronymic || drop.patronymic),
      },
    });

    await writeChangeLog(tx, {
      action: "person.merge",
      personId: keepId,
      payload: {
        keepId,
        dropId,
        drop: {
          lastName: drop.lastName,
          firstName: drop.firstName,
          patronymic: drop.patronymic,
        },
        aliasesAdded: extraAliases,
        foundedClans: drop.foundedClans,
      },
    });

    await tx.person.delete({ where: { id: dropId } });
    const after = await snapshot(tx, keepId);
    await tx.mergeSnapshot.create({ data: {
      keepId, dropId, title: [keep,drop].map(p => [formatFio(p),p.birthYear].filter(Boolean).join(" · ")).join(" / "),
      data: JSON.stringify({ before, removed, after }),
    } });
  });

  const merged = await prisma.person.findUnique({
    where: { id: keepId },
    include: { aliases: true },
  });
  if (!merged) throw new Error("Не удалось слить карточки");
  return {
    id: merged.id,
    lastName: merged.lastName,
    firstName: merged.firstName,
    patronymic: merged.patronymic,
    gender: merged.gender as PersonDTO["gender"],
    birthYear: merged.birthYear,
    deathYear: merged.deathYear,
    birthDateText: merged.birthDateText,
    deathDateText: merged.deathDateText,
    isLiving: merged.isLiving,
    sourceNote: merged.sourceNote,
    lakName: merged.lakName,
    description: merged.description,
    aliases: merged.aliases.map((alias) => alias.name),
    claimedClanId: merged.claimedClanId,
    inCensus1886: merged.inCensus1886,
  };
}
