import test from "node:test";
import assert from "node:assert/strict";
import { treeQuality } from "../lib/tree-quality.ts";

const person = (id, birthYear = null, deathYear = null, gender = "male") => ({id, birthYear, deathYear, gender});
const link = (parentId,childId) => ({parentId,childId});
const check = (people, links = [], marriages = []) => treeQuality(people,links,marriages,2027);

test("Общий предок и брак не образуют цикл", () => {
  const people = [person(1),person(2),person(3,null,null,"female"),person(4),person(5),person(6),person(7)];
  const result = check(people,[link(1,2),link(1,3),link(2,4),link(3,4)],[{personAId:5,personBId:6}]);
  assert.deepEqual(result.relations,[]);
  assert.deepEqual(result.isolated.map(row=>row.ids),[[7]]);
  assert.equal(result.dates.length,0);
});
test("В цикл не включаются потомки вне него", () => {
  const result = check([1,2,3,4].map(id=>person(id)),[link(1,2),link(2,3),link(3,1),link(3,4)]);
  assert.deepEqual(result.relations.map(r=>r.ids.sort()),[[1,2,3]]);
});
test("Два отца, родитель и супруг в собственной карточке", () => {
  const result = check([1,2,3,4].map(id=>person(id)),[link(1,3),link(2,3),link(4,4)],[{personAId:4,personBId:4}]);
  assert.equal(result.relations.length,3);
});
test("Хронология, границы возраста и пропущенные даты", () => {
  const result = check([person(1,1900),...[1912,1913,1970,1971,1899,null].map((year,i)=>person(i+2,year))],
    [2,3,4,5,6,7].map(id=>link(1,id)));
  assert.equal(result.comparable,5);
  assert.deepEqual(result.dates.map(r=>r.ids[0]),[2,5,6]);
  assert.equal(check([person(1,1920,1919),person(2,2028)]).dates.length,2);
});
test("Учитывается рождение в следующем году после смерти отца", () => {
  const result = check([person(1,null,1900),person(2,null,1900,"female"),person(3,1901),person(4,1902)],
    [link(1,3),link(2,3),link(1,4)]);
  assert.deepEqual(result.dates.map(r=>r.ids),[[3,2],[4,1]]);
});
test("4000 карточек в длинной цепочке", () => {
  const people = Array.from({length:4000},(_,i)=>person(i));
  const result = check(people,people.slice(1).map(p=>link(p.id-1,p.id)));
  assert.equal(result.relations.length+result.isolated.length,0);
});
