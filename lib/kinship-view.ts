import type { KinshipPath, KinshipStep } from "./kinship";

// Вершина существует только при непрерывном подъёме и последующем спуске.
export function branchPoint(steps: KinshipStep[]) {
  const turn = steps.findIndex(step => step.via === "child");
  if (turn < 2 || !steps.slice(1, turn).every(step => step.via === "parent") ||
      !steps.slice(turn).every(step => step.via === "child")) return null;
  return turn - 1;
}

export function kinshipTitle({ steps, relation }: KinshipPath, myId?: string | null) {
  const first = steps[0].person;
  const second = steps[steps.length - 1].person;
  if (first.id === myId && !/^(цепочка|супруг\(а\)|этот же)|общего ребёнка/.test(relation)) {
    const masculine = second.gender === "male" || /^(предок|потомок)/.test(relation);
    return `${second.firstName} — ${masculine ? "ваш" : "ваша"} ${relation}`;
  }
  return `${first.firstName} → ${second.firstName} · ${relation}`;
}
