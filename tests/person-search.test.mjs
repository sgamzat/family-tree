import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import test from "node:test";
import { indexGraph } from "../lib/graph.ts";

registerHooks({
  resolve(name, context, next) {
    if (name === "@/lib/names") return next(new URL("../lib/names.ts", import.meta.url).href, context);
    return next(name, context);
  },
});
const { searchScore, clanLookup } = await import("../lib/person-search.ts");
const person = {id:"1", firstName:"Гасан-Гусейн", lastName:"Алиев", patronymic:"Мусаевич",
  gender:"male", aliases:["Магомед"], birthYear:1928};

test("Составное имя, отчество, варианты, год и произвольный порядок", () => {
  for (const q of ["Алиев Гасан", "гусейн муса 1928", "Мухаммад", "Гасан-Гусейн", "хусейн"]) {
    assert.ok(searchScore(q)(person) >= 0, q);
  }
  assert.equal(searchScore("Гасан 1929")(person), -1);
  assert.equal(searchScore("...")(person), -1);
});

test("Точное имя выше приставки и совпадения по фамилии", () => {
  const score = searchScore("Али");
  assert.ok(score({...person,firstName:"Али"}) > score({...person,firstName:"Алихан"}));
  assert.ok(score({...person,firstName:"Алихан"}) > score(person));
});

test("Фамилия и тухум различаются, женская форма учитывается", () => {
  assert.ok(searchScore("Алиева","surname")(person) >= 0);
  assert.equal(searchScore("Алиев","clan")(person, "Горцы"), -1);
  assert.ok(searchScore("Горцы Гасан")(person,"Горцы") >= 0);
  assert.equal(searchScore("Муса","surname")(person), -1);
});

test("Тухум определяется по отцу, с защитой от циклов", () => {
  const child = {...person,id:"2",claimedClanId:"b"};
  const graph = indexGraph({people:[person,child],marriages:[],parentLinks:[
    {parentId:"1",childId:"2"},{parentId:"2",childId:"1"}]});
  const clans = [{id:"b",name:"Заявленный"},{id:"a",founderId:"1",name:"Род"}];
  assert.equal(clanLookup(graph,clans)(child).id,"a");
  assert.equal(clanLookup(graph,clans.slice(0,1))(child).id,"b");
});
