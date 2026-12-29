import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { writeChangeLog } from "@/lib/changelog";
import { formatFio, type RelationRole } from "@/lib/names";

const identity = { id: true, firstName: true, lastName: true, patronymic: true, birthYear: true, gender: true };
type Identity = Prisma.PersonGetPayload<{ select: typeof identity }>;
function label(p: Identity) {
  return formatFio(p) + (p.birthYear ? ` (${p.birthYear})` : "");
}
function pair(a: string, b: string) {
  return a < b ? { personAId: a, personBId: b } : { personAId: b, personBId: a };
}
function key(a: string, b: string) {
  return JSON.stringify(pair(a, b));
}

async function married(tx: Prisma.TransactionClient, a: string, b: string) {
  return tx.marriage.findFirst({ where: { OR: [{personAId: b, personBId: a}, {personAId: a, personBId: b}] } });
}

async function lastDecision(tx: Prisma.TransactionClient, a: string, b: string) {
  const { personAId, personBId } = pair(a,b);
  const entries = await tx.changeLog.findMany({
    where: { personId: personAId, action: { in: ["marriage.skip", "marriage.unchecked"] } },
    orderBy: { createdAt: "desc" },
    select: { action:true, payload:true },
  });
  return entries.find(entry => JSON.parse(entry.payload).relativeId === personBId);
}

// The returned id binds consent to the other parent shown in the form.
export async function marriagePreview(personId: string, role: RelationRole, relativeId: string, secondId: string, newParent: boolean) {
  if (role === "spouse") return null;
  const child = role === "child";
  const first = child ? personId : relativeId;
  if (child && newParent) return { id: "new", name: "", checked: true };
  const childId = child ? relativeId : personId;
  let other: Identity | null = null;
  if (child && secondId) {
    other = await prisma.person.findUnique({ where: {id: secondId}, select: identity });
  } else if (childId) {
    const links = await prisma.parentChild.findMany({
      where: { childId, parentId: {not: first} }, select: {parent: {select: identity}},
    });
    if (links.length === 1) other = links[0].parent;
  }
  if (!other || first === other.id) return null;
  if (first && await married(prisma, first, other.id)) return { married: true, name: label(other) };
  const decision = first && await lastDecision(prisma, first, other.id);
  return { id: other.id, name: label(other), checked: !decision };
}

async function record(tx: Prisma.TransactionClient, a: string, b: string, action: "marriage.skip" | "marriage.unchecked" | "relation.add") {
  const {personAId, personBId} = pair(a,b);
  if (action === "relation.add") await tx.marriage.create({data: {personAId, personBId}});
  await writeChangeLog(tx, {action, personId: personAId, payload: {relativeId: personBId, role: "spouse"}});
}

export async function applyMarriage(tx: Prisma.TransactionClient, childId: string, first: string, expected: string, checked: boolean) {
  const links = await tx.parentChild.findMany({where: {childId}});
  const other = links.find(l => l.parentId !== first)?.parentId;
  if (links.length !== 2 || !other || other !== expected) {
    throw new Error("Состав родителей изменился. Откройте карточку заново.");
  }
  if (await married(tx, first, other)) return;
  if (!checked && await lastDecision(tx, first, other)) return;
  await record(tx, first, other, checked ? "relation.add" : "marriage.unchecked");
}

export async function marriageReviews() {
  const [links, marriages, ignored] = await Promise.all([
    prisma.parentChild.findMany({select: {parent: {select:identity}, child: {select:identity}}}),
    prisma.marriage.findMany({select: {personAId:true,personBId:true}}),
    prisma.changeLog.findMany({where: {action:"marriage.skip"},select:{personId:true,payload:true}}),
  ]);
  const known = new Set(marriages.map(m => key(m.personAId, m.personBId)));
  const skipped = new Set(ignored.map(row => key(row.personId!, JSON.parse(row.payload).relativeId)));
  const families = new Map<string, Identity[]>();
  for (const {child,parent} of links) {
    const parents = families.get(child.id) ?? [];
    parents.push(parent);
    families.set(child.id, parents);
  }
  const rows = new Map<string, {parents: {id:string; name:string}[]; children: string[]; skipped:boolean}>();
  for (const {child} of links) {
    const parents = families.get(child.id);
    if (!parents || parents.length !== 2) continue;
    families.delete(child.id);
    const [a,b] = parents;
    const id = key(a.id,b.id);
    if (a.gender === b.gender || known.has(id)) continue;
    if (!rows.has(id)) rows.set(id, {parents: parents.map(p => ({id:p.id,name:label(p)})), children:[], skipped:skipped.has(id)});
    rows.get(id)!.children.push(label(child));
  }
  return [...rows.values()].sort((a,b) => a.parents[0].name.localeCompare(b.parents[0].name,"ru"));
}

export async function reviewMarriage(a: string, b: string, confirm: boolean) {
  if (!a || !b || a === b) throw new Error("Проверьте родителей");
  await prisma.$transaction(async tx => {
    const links = await tx.parentChild.findMany({where: {parentId: a, child: {asChild: {some: {parentId:b}}}},
      select: {child: {select: {asChild: {select: {parent:{select:{gender:true}}}}}}}});
    if (!links.some(({child}) => child.asChild.length === 2 && child.asChild[0].parent.gender !== child.asChild[1].parent.gender)) {
      throw new Error("Общий ребёнок не найден. Обновите список.");
    }
    if (await married(tx,a,b)) return;
    if (!confirm && (await lastDecision(tx,a,b))?.action === "marriage.skip") return;
    await record(tx,a,b,confirm ? "relation.add" : "marriage.skip");
  });
}
