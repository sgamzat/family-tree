import test from "node:test";
import assert from "node:assert/strict";
import { labelMode, nameInitials } from "../lib/tree-labels.ts";

test("Подписи меняются на границах масштаба", () => {
  assert.deepEqual([1.6,.85,.84,.5,.49,.34,.33,.2,.19,.06].map(labelMode),
    ["details","details","wrapped","wrapped","short","short","initials","initials","overview","overview"]);
});
test("Инициалы учитывают двойные имена и лакскую орфографию", () => {
  assert.equal(nameInitials("Гасан-Гусейн"),"ГГ");
  assert.equal(nameInitials(" Магомедхан "),"М");
  assert.equal(nameInitials("  Али  Гасан "),"АГ");
  assert.equal(nameInitials("Ӏиса"),"Ӏ");
  assert.equal(nameInitials(""),"");
});
