import type { IndexedGraph } from "@/lib/graph";
import type { PersonDTO } from "@/lib/names";

/** Виды древа на странице человека. */
export type TreeView = "close" | "all" | "tukhum" | "village";

export const TREE_VIEWS: ReadonlyArray<{ value: TreeView; label: string }> = [
  { value: "close", label: "Близкие" },
  { value: "all", label: "Все родные" },
  { value: "tukhum", label: "Тухум" },
  { value: "village", label: "Всё село" },
];

export const DEPTHS = [3, 4, 5, "all"] as const;
export type Depth = 1 | 2 | (typeof DEPTHS)[number];

function people(graph: IndexedGraph, ids: Iterable<string>): PersonDTO[] {
  const out: PersonDTO[] = [];
  for (const id of ids) {
    const person = graph.byId.get(id);
    if (person) out.push(person);
  }
  return out;
}

function addSpouses(graph: IndexedGraph, set: Set<string>, id: string) {
  for (const spouseId of graph.spousesOf.get(id) ?? []) set.add(spouseId);
}

/**
 * «Близкие»: предки по обеим сторонам, братья и сёстры,
 * супруги, потомки — и супруги тех, кто ниже, и вторые родители детей.
 */
export function closePeople(graph: IndexedGraph, personId: string, depth: Depth = 3): PersonDTO[] {
  const limit = depth === "all" ? Infinity : depth;
  const ancestors = new Set([personId]);
  const descendants = new Set([personId]);
  const set = new Set<string>([personId]);
  addSpouses(graph, set, personId);

  let level = [personId];
  for (let up = 0; level.length && up < limit; up += 1) {
    const next: string[] = [];
    for (const id of level) {
      for (const parentId of graph.parentsOf.get(id) ?? []) {
        if (ancestors.has(parentId)) continue;
        ancestors.add(parentId);
        set.add(parentId);
        next.push(parentId);
      }
    }
    level = next;
  }

  for (const parentId of graph.parentsOf.get(personId) ?? []) {
    for (const siblingId of graph.childrenOf.get(parentId) ?? []) set.add(siblingId);
  }
  // Родители супругов: тесть, тёща, свёкор, свекровь.
  for (const spouseId of graph.spousesOf.get(personId) ?? []) {
    for (const parentId of graph.parentsOf.get(spouseId) ?? []) set.add(parentId);
  }

  level = [personId];
  for (let down = 0; level.length && down < limit; down += 1) {
    const next: string[] = [];
    for (const id of level) {
      for (const childId of graph.childrenOf.get(id) ?? []) {
        if (descendants.has(childId)) continue;
        descendants.add(childId);
        set.add(childId);
        addSpouses(graph, set, childId);
        for (const coParent of graph.parentsOf.get(childId) ?? []) set.add(coParent);
        next.push(childId);
      }
    }
    level = next;
  }

  return people(graph, set);
}

/**
 * «Все родные»: все, до кого от человека можно дойти по любой цепочке —
 * через родителей, детей и браки, в том числе через кого-то.
 */
export function allRelatives(graph: IndexedGraph, personId: string, maxSteps = Infinity): PersonDTO[] {
  if (!graph.byId.has(personId)) return [];
  const seen = new Set<string>([personId]);
  const queue: Array<[string, number]> = [[personId, 0]];
  for (const [id, steps] of queue) {
    if (steps >= maxSteps) break;
    for (const next of [
      ...(graph.parentsOf.get(id) ?? []),
      ...(graph.childrenOf.get(id) ?? []),
      ...(graph.spousesOf.get(id) ?? []),
    ]) {
      if (seen.has(next) || !graph.byId.has(next)) continue;
      seen.add(next);
      queue.push([next, steps + 1]);
    }
  }
  return people(graph, seen);
}

function fatherOf(graph: IndexedGraph, id: string): string | null {
  return (
    (graph.parentsOf.get(id) ?? []).find(
      (parentId) => graph.byId.get(parentId)?.gender === "male",
    ) ?? null
  );
}

/** Самый верхний известный предок по отцам. */
export function paternalRoot(graph: IndexedGraph, personId: string): string {
  let current = personId;
  const seen = new Set<string>();
  while (!seen.has(current)) {
    seen.add(current);
    const father = fatherOf(graph, current);
    if (!father) break;
    current = father;
  }
  return current;
}

/**
 * «Тухум»: род по мужской линии от самого верхнего известного предка по отцам.
 * Дочери показаны, их дети — нет: они уже из рода мужа. Жёны мужчин рода показаны.
 */
export function tukhumPeople(
  graph: IndexedGraph,
  personId: string,
): { people: PersonDTO[]; rootId: string } {
  const rootId = paternalRoot(graph, personId);
  const set = new Set<string>([rootId]);
  const visited = new Set<string>([rootId]);
  const queue = [rootId];
  for (let i = 0; i < queue.length; i += 1) {
    const id = queue[i];
    if (graph.byId.get(id)?.gender !== "male") continue;
    addSpouses(graph, set, id);
    for (const childId of graph.childrenOf.get(id) ?? []) {
      set.add(childId);
      // Мать ребёнка — жена, даже если брак не записан.
      for (const parentId of graph.parentsOf.get(childId) ?? []) set.add(parentId);
      if (visited.has(childId)) continue;
      visited.add(childId);
      queue.push(childId);
    }
  }
  return { people: people(graph, set), rootId };
}

/** Обходим только открытые ветви. Брак не меняет поколение.
 * Разные пути к общему предку могут иметь разную длину, поэтому
 * посещённые состояния различаем по уровню, карточки — только по id.
 */
export function visiblePeople(
  graph: IndexedGraph,
  focus: string,
  view: TreeView,
  depth: Depth,
  clan?: PersonDTO[],
): PersonDTO[] {
  if (view === "village") return [...graph.byId.values()];
  if (view === "close") {
    if (depth === "all") return allRelatives(graph, focus);
    const direct = closePeople(graph, focus, depth);
    if (depth <= 3) return direct;

    // Боковые ветви расширяем по кратчайшему пути. Каждая связь, включая
    // брак, стоит один шаг, чтобы не раскрыть всё село через цепочку браков.
    const shown = new Map(direct.map(person => [person.id, person]));
    for (const person of allRelatives(graph, focus, depth)) shown.set(person.id, person);
    return [...shown.values()];
  }
  const scope = view === "tukhum" ? (clan ?? tukhumPeople(graph, focus).people) : null;
  if (depth === "all") return scope ?? allRelatives(graph, focus);

  const limit = depth;
  const allowed = scope && new Set(scope.map(person => person.id));
  const reached = new Map<string, Set<number>>();
  const queue: Array<[string, number]> = [];
  function visit(id: string, level: number) {
    if (Math.abs(level) > limit || !graph.byId.has(id) || (allowed && !allowed.has(id))) return;
    const levels = reached.get(id) ?? new Set<number>();
    if (levels.has(level)) return;
    levels.add(level);
    reached.set(id, levels);
    queue.push([id, level]);
  }
  visit(focus, 0);
  for (const [id, level] of queue) {
    for (const parent of graph.parentsOf.get(id) ?? []) visit(parent, level + 1);
    for (const child of graph.childrenOf.get(id) ?? []) visit(child, level - 1);
    for (const spouse of graph.spousesOf.get(id) ?? []) visit(spouse, level);
  }
  return scope ? scope.filter(person => reached.has(person.id)) : people(graph, reached.keys());
}

/** Внутри одной ветви каждая следующая глубина включает предыдущую. */
export function generationOptions(graph: IndexedGraph, focus: string, view: TreeView, clan?: PersonDTO[]) {
  const branch = view === "village" ? "close" : view;
  return DEPTHS.map(depth => ({
    depth,
    people: visiblePeople(graph, focus, branch, depth, clan),
  }));
}

export function generationSteps(options: ReturnType<typeof generationOptions>, depth: Depth) {
  const current = options.find(option => option.depth === depth) ?? options[0];
  const smaller = options.filter(option => option.people.length < current.people.length);
  const last = smaller.at(-1);
  return {
    current,
    previous: last && smaller.find(option => option.people.length === last.people.length),
    next: options.find(option => option.people.length > current.people.length),
  };
}
