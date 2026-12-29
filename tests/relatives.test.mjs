import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { parsePersonInput } from "../lib/names.ts";

test("Родители и дети в отдельной базе", async t => {
  const dir = mkdtempSync(join(tmpdir(), "kamasha-relatives-"));
  const url = "file:" + join(dir, "test.db");
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = url;
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === "server-only" || name === "@/lib/auth") {
        return next("data:text/javascript,export const currentUser = async () => null", context);
      }
      if (name.startsWith("@/lib/")) return next(new URL("../" + name.slice(2) + ".ts", import.meta.url).href, context);
      return next(name, context);
    },
  });
  t.after(() => {
    hooks.deregister();
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "db", "push", "--skip-generate"]);
  const { prisma } = await import("../lib/db.ts");
  const { createPerson, addRelation, getFamily } = await import("../lib/people.ts");
  try {
    const input = (firstName, gender, extra) => parsePersonInput({firstName, gender, ...extra});
    const father = await createPerson(input("Магомедхан", "male"));
    const mother = await createPerson(input("Патимат", "female"));
    const child = opts => addRelation({personId: father.id, role: "child", ...opts});
    await addRelation({personId: father.id, role: "spouse", existingPersonId: mother.id});
    const son = await child({secondParentId: mother.id, newPerson: input("Абдула", "male", {
      sourceNote: "Семейный архив", description: "Работал учителем",
    }), sourceNote: "Семейный архив"});
    const daughter = await child({siblingOfId: son.linkedId, newPerson: input("Тамари", "female")});
    const a = await getFamily(son.linkedId);
    const b = await getFamily(daughter.linkedId);
    assert.equal(a.mother.id, mother.id);
    assert.equal(a.person.description, "Работал учителем");
    assert.equal(a.person.sourceNote, "Семейный архив");
    assert.equal(b.mother, null);
    assert.equal(b.father.id, father.id);
    assert.equal(b.siblings[0].id, a.person.id);
    assert.equal(await prisma.parentChild.count({where: {sourceNote: "Семейный архив"}}), 2);
    const maternal = await addRelation({personId: mother.id, role: "child", newPerson: input("Залму", "female")});
    assert.equal((await getFamily(maternal.linkedId)).father, null);
    const other = await createPerson(input("Роза", "female"));
    await assert.rejects(child({existingPersonId: maternal.linkedId, secondParentId: other.id}), /другая мать/);
    assert.equal((await getFamily(maternal.linkedId)).father, null);
    await assert.rejects(child({existingPersonId: maternal.linkedId, siblingOfId: son.linkedId}), /другой общий/);
    await child({existingPersonId: maternal.linkedId, secondParentId: mother.id, siblingOfId: son.linkedId});
    assert.equal((await getFamily(maternal.linkedId)).father.id, father.id);
    const first = await child({newPerson: input("Муса", "male"), newParent: input("Амина", "female")});
    const next = await child({newPerson: input("Патима", "female"), secondParentId: first.selectedParent.id});
    assert.equal((await getFamily(next.linkedId)).mother.id, first.selectedParent.id);
    assert.equal(await prisma.marriage.count(), 1);
    await assert.rejects(addRelation({personId: son.linkedId, role: "child", existingPersonId: father.id}), /потомка/);
    await assert.rejects(child({secondParentId: father.id, newPerson: input("Иса", "male")}), /пол второго/);
    assert.equal(await prisma.person.count({where: {firstName: "Иса"}}), 0);

    const { marriagePreview, marriageReviews, reviewMarriage } = await import("../lib/parent-marriages.ts");
    const preview = (id, role, relative = "", second = "") => marriagePreview(id,role,relative,second,false);
    assert.equal(await preview(father.id,"child"), null);
    assert.equal((await preview(father.id,"child","",mother.id)).married,true);
    const proposed = await preview(father.id,"child","",other.id);
    assert.equal(proposed.checked,true);
    await child({newPerson:input("Иса","male"),secondParentId:other.id,marriageWith:proposed.id,markMarried:true});
    await child({newPerson:input("Мурад","male"),secondParentId:other.id,marriageWith:other.id,markMarried:true});
    assert.equal(await prisma.marriage.count(),2);

    const late = await child({newPerson:input("Наида","female")});
    const latePreview = await preview(late.linkedId,"mother");
    assert.equal(latePreview.id,father.id);
    await addRelation({personId:late.linkedId, role:"mother", newPerson:input("Мария","female"),
      marriageWith:latePreview.id, markMarried:true});
    assert.equal(await prisma.marriage.count(),3);
    await child({newPerson:input("Марат","male"),newParent:input("Зарема","female"),marriageWith:"new",markMarried:true});
    assert.equal(await prisma.marriage.count(),4);

    const unwed = await child({newPerson:input("Рашид","male"),newParent:input("Зайнаб","female"),
      marriageWith:"new",markMarried:false});
    const partner = unwed.selectedParent.id;
    assert.equal((await preview(father.id,"child","",partner)).checked,false);
    const onlyFather = await child({newPerson:input("Даниял","male")});
    const picked = await preview(partner,"child",onlyFather.linkedId);
    assert.equal(picked.id,father.id);
    await addRelation({personId:partner,role:"child",existingPersonId:onlyFather.linkedId,
      marriageWith:picked.id,markMarried:false});
    assert.equal(await prisma.marriage.count(),4);
    const findPair = async () => (await marriageReviews()).find(row => row.parents.some(p => p.id === partner));
    assert.equal((await findPair()).children.length,2);
    await reviewMarriage(partner,father.id,false);
    assert.equal((await findPair()).skipped,true);
    assert.equal(await prisma.marriage.count(),4);
    await reviewMarriage(father.id,partner,true);
    await reviewMarriage(partner,father.id,true);
    assert.equal(await findPair(),undefined);
    assert.equal(await prisma.marriage.count(),5);
    await assert.rejects(reviewMarriage(partner,son.linkedId,true),/Общий ребёнок/);
    await assert.rejects(child({newPerson:input("Проверка","male"),secondParentId:other.id,
      marriageWith:partner,markMarried:true}),/Состав родителей/);
    assert.equal(await prisma.person.count({where:{firstName:"Проверка"}}),0);
  } finally {
    await prisma.$disconnect();
  }
});
