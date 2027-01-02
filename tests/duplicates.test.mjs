import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { parsePersonInput } from "../lib/names.ts";

test("Объединение и восстановление карточек", async t => {
  const dir = mkdtempSync(join(tmpdir(), "kamasha-relatives-"));
  const url = "file:" + join(dir, "test.db");
  process.env.ACCOUNTS_DIR = dir;
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = url;
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === "server-only" || name === "@/lib/auth") {
        return next("data:text/javascript,export const isKeeper = role => ['owner','admin'].includes(role);export const currentUser = async () => null", context);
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
  const { createPerson, addRelation, searchDirectory } = await import("../lib/people.ts");
  try {
    const input = (firstName, gender, extra) => parsePersonInput({firstName, gender, ...extra});
    const { mergePeople, undoMerge, findDuplicatePairs } = await import("../lib/duplicates.ts");
    const { createRequest, decideRequest } = await import("../lib/requests.ts");
    const make = (name, data) => createPerson(input(name,"male",data));
    const a = await make("Магомед",{ birthYear:1861, sourceNote:"Книга" });
    const b = await make("Магомед",{ birthYear:1866, birthDateText:"около 1866",
      lakName:"Лакское", sourceNote:"Архив", aliases:["Магомет"] });
    await make("Магомед",{ birthYear:1876 });
    assert.equal((await findDuplicatePairs()).length,1);
    assert.equal((await searchDirectory("Лакское","all",0,[])).total,1);
    const parent = await make("Али");
    const other = await make("Гасан");
    const link = (parent, child) => addRelation({ personId:parent.id, role:"child", existingPersonId:child.id });
    await link(parent,a);
    await link(other,b);
    await assert.rejects(mergePeople(a.id,b.id),/разные отцы/);
    await assert.rejects(mergePeople(other.id,b.id),/предка/);
    await prisma.parentChild.deleteMany({ where:{parentId:other.id} });
    await link(parent,b);
    const son = await make("Умар");
    await link(b,son);
    const user = {id:"1",name:"Житель",role:"viewer"};
    const request = await createRequest(user,{ kind:"person.merge",personId:b.id,keepId:a.id });
    for (const decision of ["approve","reject"]) {
      await assert.rejects(decideRequest({...user,id:"2",role:"admin"},request.id,decision),/владелец/);
    }
    await decideRequest({...user,id:"3",role:"owner"},request.id,"approve");
    const snapshot = await prisma.mergeSnapshot.findFirstOrThrow();
    const merged = await prisma.person.findUniqueOrThrow({where:{id:a.id}});
    assert.equal(merged.lakName,"Лакское");
    assert.equal(merged.sourceNote,"Книга\n\nАрхив");
    const update = data => prisma.person.update({where:{id:a.id},data});
    await update({sourceNote:"Новый источник"});
    await assert.rejects(undoMerge(snapshot.id),/сверка/);
    await update({sourceNote:merged.sourceNote,description:"Добавлено позже"});
    await undoMerge(snapshot.id);
    assert.equal((await prisma.person.findUniqueOrThrow({where:{id:a.id}})).description,"Добавлено позже");
    assert.equal((await prisma.person.findUniqueOrThrow({where:{id:b.id}})).lakName,"Лакское");
    assert.equal((await prisma.parentChild.findFirstOrThrow({where:{childId:son.id}})).parentId,b.id);
    await assert.rejects(undoMerge(snapshot.id),/уже отменено/);
  } finally {
    await prisma.$disconnect();
  }
});
