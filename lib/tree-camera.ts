export type Camera = { k: number; ox: number; oy: number };
type Point = { x: number; y: number };
type Size = { width: number; height: number };

// Симметричное поле вокруг человека оставляет его на месте даже у края ветви.
export function centeredCamera(frame: Size, layout: Size, center: Point, minZoom: number): Camera {
  const xRadius = Math.max(center.x, layout.width - center.x, 1);
  const yRadius = Math.max(center.y, layout.height - center.y, 1);
  const k = Math.max(minZoom, Math.min(1,
    (frame.width / 2 - 12) / xRadius,
    (frame.height / 2 - 12) / yRadius,
  ));
  return { k, ox: frame.width / 2 - center.x * k, oy: frame.height / 2 - center.y * k };
}

// Переносим начало анимации в новую систему координат после перестройки ветвей.
export function rebaseCamera(view: Camera, oldCenter: Point, newCenter: Point): Camera {
  return {
    k: view.k,
    ox: view.ox + (oldCenter.x - newCenter.x) * view.k,
    oy: view.oy + (oldCenter.y - newCenter.y) * view.k,
  };
}
