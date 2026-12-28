import test from "node:test";
import assert from "node:assert/strict";
import { centeredCamera, rebaseCamera } from "../lib/tree-camera.ts";

test("При смене глубины центр остаётся на месте, крайние карточки помещаются", () => {
  for (const width of [320,390,1100]) {
    const frame = {width,height:600};
    const center = {x:140,y:500};
    const layout = {width:650,height:625};
    const {k,ox,oy} = centeredCamera(frame,layout,center,.06);
    assert.ok(Math.abs(center.x*k + ox - width/2)<.001);
    assert.ok(Math.abs(center.y*k + oy - 300)<.001);
    assert.ok(ox>=11.99 && oy>=11.99);
    assert.ok(ox+layout.width*k<=width-11.99 && oy+layout.height*k<=588.01);
    const smaller = centeredCamera(frame,{width:280,height:180},{x:140,y:90},.06);
    assert.ok(smaller.k>k && smaller.k<=1);
  }
});

test("После перестройки плавный переход начинается с прежнего положения человека", () => {
  const view = {k:.5,ox:40,oy:25};
  const moved = rebaseCamera(view,{x:300,y:150},{x:600,y:300});
  assert.equal(moved.ox+600*moved.k,190);
  assert.equal(moved.oy+300*moved.k,100);
});

test("Для большого села сохраняется минимальный масштаб", () => {
  assert.equal(centeredCamera({width:320,height:560},{width:88000,height:800},{x:200,y:200},.06).k,.06);
});
