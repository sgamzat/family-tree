import test from "node:test";
import assert from "node:assert/strict";
import { indexGraph } from "../lib/graph.ts";
import { layoutTree, BOX_H, BOX_W } from "../lib/tree-layout.ts";
import * as views from "../lib/tree-views.ts";

function family(edges, marriages = [], isolated = []) {
  const ids = new Set([...edges.flat(), ...marriages.flat(), ...isolated]);
  return indexGraph({
    people: [...ids].map(id => ({ id, firstName: id, gender: id.startsWith("f") ? "female" : "male" })),
    parentLinks: edges.map(([parentId, childId]) => ({ parentId, childId })),
    marriages: marriages.map(([personAId, personBId]) => ({ personAId, personBId })),
  });
}

const cousins = family([
  ["a","fb"],["fa","fb"],["a","fc"],["fa","fc"],
  ["fb","d"],["fc","fe"],["d","x"],["fe","x"],
], [["a","fa"],["d","fe"]], ["other"]);

test("Общие предки двух супругов представлены один раз, карточки не пересекаются", () => {
  const people = views.allRelatives(cousins, "x");
  const { boxes, lines } = layoutTree(people, cousins, "x");
  assert.deepEqual(boxes.map(b => b.person.id).sort(), ["a","d","fa","fb","fc","fe","x"]);
  assert.ok(lines.some(line => line.kind === "spouse"));
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      assert.ok(Math.abs(a.x - b.x) >= BOX_W || Math.abs(a.y - b.y) >= BOX_H);
    }
  }
});

const ids = (...args) => views.visiblePeople(...args).map(p => p.id).sort();
test("Три поколения в обе стороны по умолчанию, границы 1–5 и Все", () => {
  const chain = family(Array.from({length: 12}, (_, i) => [String(i), String(i+1)]));
  assert.equal(views.closePeople(chain, "6").length, 7);
  for (const view of ["close","all","tukhum"]) {
    for (let depth = 1; depth <= 5; depth++) {
      assert.deepEqual(ids(chain,"6",view,depth), Array.from({length: 2*depth+1},(_,i)=>String(6-depth+i)).sort());
    }
    assert.equal(ids(chain,"6",view,"all").length,13);
  }
});
test("Две ветви к общим предкам, брак, отдельная семья и смена центра", () => {
  assert.deepEqual(ids(cousins,"x","all",1),["d","fe","x"]);
  assert.deepEqual(ids(cousins,"d","all",1),["d","fb","fc","fe","x"]);
  assert.deepEqual(ids(cousins,"x","all",3),ids(cousins,"x","all","all"));
  assert.equal(ids(cousins,"x","village",1).length,8);
});
test("Не зацикливается при ошибке в исходных данных", () => {
  const cycle = family([["a","b"],["b","a"]]);
  for (const d of [1,"all"]) for (const mode of ["close","all","tukhum"])
    assert.deepEqual(ids(cycle,"a",mode,d),["a","b"]);
});
test("4000 человек, включая несвязанные семьи", () => {
  const graph = family(Array.from({length:3998},(_,i)=>[String(i>>1),String(i+1)]),[],["other"]);
  assert.equal(ids(graph,"0","close",3).length,15);
  assert.equal(ids(graph,"0","all","all").length,3999);
  assert.equal(ids(graph,"0","village",3).length,4000);
});
test("Короткий путь к общему предку сохраняется при ограничении глубины", () => {
  const graph = family([["a","b"],["a","c"],["c","d"],["b","x"],["d","x"]]);
  for (const mode of ["close","all"]) {
    assert.deepEqual(ids(graph,"x",mode,1),["b","d","x"]);
    assert.deepEqual(ids(graph,"x",mode,2),["a","b","c","d","x"]);
  }
});
test("Близкие включают супруга, его родителей, второго родителя и сиблингов", () => {
  const graph = family([["a","b"],["a","c"],["b","d"],["fe","d"],["f","fg"]], [["b","fg"]]);
  assert.deepEqual(ids(graph,"b","close",1),["a","b","c","d","f","fe","fg"]);
});
