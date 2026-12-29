import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@/lib/")) {
      return next(new URL("../" + name.slice(2) + ".ts", import.meta.url).href, context);
    }
    return next(name, context);
  },
});
const { findAllKinshipPaths } = await import("../lib/kinship.ts");

function family(edges, marriages = [], from = "a", to = "B") {
  const ids = new Set([from, to, ...edges.flat(), ...marriages.flat()]);
  return findAllKinshipPaths({
    people: [...ids].map(id => ({
      id, firstName: id, lastName: "", patronymic: "",
      gender: /^[A-Z]/.test(id) ? "female" : "male",
    })),
    parentLinks: edges.map(([parentId, childId]) => ({ parentId, childId })),
    marriages: marriages.map(([personAId, personBId]) => ({ personAId, personBId })),
  }, from, to);
}

test("Абдула и Тамари: мать Тамари не указана", () => {
  const links = [["m","a"],["P","a"],["m","B"]];
  assert.equal(family(links).primary.relation, "сестра");
  assert.equal(family(links, [], "B","a").primary.relation, "брат");
  assert.equal(family([...links,["T","B"]]).primary.relation, "сестра по отцу");
  const full = family([...links,["P","B"]]);
  assert.equal(full.primary.relation, "родная сестра");
  assert.equal(full.alternates.length, 0);
  assert.equal(family([["P","a"],["P","B"],["m","a"],["t","B"]]).primary.relation,"сестра по матери");
});

test("Общие дети не подтверждают брак", () => {
  const links = [["a","c"],["B","c"],["a","d"],["B","d"]];
  const pair = family(links);
  assert.equal(pair.primary.relation, "мать общего ребёнка");
  assert.equal(pair.alternates.length, 0);
  assert.equal(family(links,[["a","B"]]).primary.relation, "жена");
});

test("Брак и две независимые линии через предков", () => {
  const result = family([["p","a"],["q","B"],["g","p"],["g","q"],["G","p"],["G","q"],
    ["r","a"],["s","B"],["h","r"],["h","s"]], [["a","B"]]);
  assert.equal(result.primary.relation, "жена");
  assert.deepEqual(result.alternates.map(p => p.relation), ["двоюродная сестра","двоюродная сестра"]);
  assert.deepEqual(result.alternates.map(p => p.steps[1].person.id), ["p","r"]);
});

test("Путь через предка длиннее восьми шагов сохраняется", () => {
  const ids = ["a","b","c","d","e","f","g","h","i","j","B"];
  const result = family(ids.slice(1).map((id,i) => i<5 ? [id,ids[i]] : [ids[i],id]), [["a","B"]]);
  assert.equal(result.alternates[0].steps.length, 11);
  assert.ok(family([]).error);
});
