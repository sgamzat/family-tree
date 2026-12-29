import { formatFio, type PersonDTO } from "@/lib/names";
import {
  indexGraph,
  neighbors,
  type IndexedGraph,
  type KinGraph,
  type KinStepType,
} from "@/lib/graph";

export type KinshipStep = {
  person: PersonDTO;
  via: KinStepType | null;
};

export type KinshipResult = {
  from: PersonDTO;
  to: PersonDTO;
  relation: string;
  sentence: string;
  steps: KinshipStep[];
};

type PathNode = {
  id: string;
  via: KinStepType | null;
  prev: PathNode | null;
};

function shortestPath(
  graph: IndexedGraph,
  fromId: string,
  toId: string,
): PathNode | null {
  const visited = new Set<string>([fromId]);
  const queue: PathNode[] = [{ id: fromId, via: null, prev: null }];

  for (let i = 0; i < queue.length; i += 1) {
    const node = queue[i];
    if (node.id === toId) return node;
    for (const next of neighbors(graph, node.id)) {
      if (visited.has(next.id)) continue;
      visited.add(next.id);
      queue.push({ id: next.id, via: next.type, prev: node });
    }
  }
  return null;
}

function unwind(end: PathNode): Array<{ id: string; via: KinStepType | null }> {
  const items: Array<{ id: string; via: KinStepType | null }> = [];
  let current: PathNode | null = end;
  while (current) {
    items.push({ id: current.id, via: current.via });
    current = current.prev;
  }
  return items.reverse();
}

function byGender(gender: PersonDTO["gender"], male: string, female: string) {
  return gender === "male" ? male : female;
}

function ancestorWord(up: number, gender: PersonDTO["gender"]): string {
  if (up === 1) return byGender(gender, "отец", "мать");
  if (up === 2) return byGender(gender, "дед", "бабушка");
  if (up === 3) return byGender(gender, "прадед", "прабабушка");
  if (up === 4) return byGender(gender, "прапрадед", "прапрабабушка");
  return `предок (${up} покол.)`;
}

function descendantWord(down: number, gender: PersonDTO["gender"]): string {
  if (down === 1) return byGender(gender, "сын", "дочь");
  if (down === 2) return byGender(gender, "внук", "внучка");
  if (down === 3) return byGender(gender, "правнук", "правнучка");
  if (down === 4) return byGender(gender, "праправнук", "праправнучка");
  return `потомок (${down} покол.)`;
}

function cousinPrefix(degree: number): { male: string; female: string } {
  if (degree === 1) return { male: "двоюродный", female: "двоюродная" };
  if (degree === 2) return { male: "троюродный", female: "троюродная" };
  return { male: `${degree + 1}-юродный`, female: `${degree + 1}-юродная` };
}

function bloodRelation(
  up: number,
  down: number,
  gender: PersonDTO["gender"],
): string {
  if (up === 0 && down === 0) return "этот же человек";
  if (up === 0) return descendantWord(down, gender);
  if (down === 0) return ancestorWord(up, gender);
  if (up === 1 && down === 1) return byGender(gender, "брат", "сестра");
  if (down === 1 && up >= 2) {
    if (up === 2) return byGender(gender, "дядя", "тётя");
    // Брат или сестра предка: брат прадеда — двоюродный прадед.
    const elder = ancestorWord(up - 1, gender);
    return `${byGender(gender, "двоюродный", "двоюродная")} ${elder}`;
  }
  if (up === 1 && down >= 2) {
    if (down === 2) return byGender(gender, "племянник", "племянница");
    return byGender(gender, "внучатый племянник", "внучатая племянница");
  }

  const degree = Math.min(up, down) - 1;
  const removed = Math.abs(up - down);
  const prefix = cousinPrefix(Math.max(degree, 1));
  const cousin = byGender(
    gender,
    `${prefix.male} брат`,
    `${prefix.female} сестра`,
  );
  if (removed === 0) return cousin;
  return `${cousin} (${removed} покол. разницы)`;
}

function describeBlood(types: KinStepType[], to: PersonDTO): string | null {
  if (types.some((type) => type === "spouse")) return null;
  const up = types.filter((type) => type === "parent").length;
  const down = types.filter((type) => type === "child").length;
  if (up + down !== types.length) return null;
  const firstChild = types.findIndex((type) => type === "child");
  if (firstChild === -1) return bloodRelation(up, 0, to.gender);
  // Кровное родство — только «вверх, потом вниз». Путь «вверх-вниз-вверх» не описывается так.
  const onlyParentsThenChildren =
    types.slice(0, firstChild).every((type) => type === "parent") &&
    types.slice(firstChild).every((type) => type === "child");
  if (!onlyParentsThenChildren) return null;
  return bloodRelation(up, down, to.gender);
}

function inLawRelation(
  types: KinStepType[],
  from: PersonDTO,
  to: PersonDTO,
  people: PersonDTO[],
): string | null {
  const spouseAt = types.indexOf("spouse");
  if (spouseAt === -1) return null;
  if (types.filter((type) => type === "spouse").length !== 1) return null;

  const before = types.slice(0, spouseAt);
  const after = types.slice(spouseAt + 1);

  if (before.length === 0 && after.length === 0) {
    return byGender(to.gender, "муж", "жена");
  }

  if (before.length === 0) {
    const ofSpouse = describeBlood(after, to);
    if (!ofSpouse) return null;
    if (after.length === 1 && after[0] === "parent") {
      return from.gender === "male"
        ? byGender(to.gender, "тесть", "тёща")
        : byGender(to.gender, "свекор", "свекровь");
    }
    if (after.join("-") === "parent-child") {
      return from.gender === "male"
        ? byGender(to.gender, "шурин", "свояченица")
        : byGender(to.gender, "деверь", "золовка");
    }
    if (after[0] === "child" && after.length === 1) {
      return byGender(to.gender, "сын", "дочь") + (from.gender === "male" ? " жены" : " мужа");
    }
    return `${ofSpouse} супруга`;
  }

  if (after.length === 0) {
    if (before.join("-") === "parent") {
      return byGender(to.gender, "муж матери", "жена отца");
    }
    if (before.join("-") === "child") {
      return byGender(to.gender, "зять", "невестка");
    }
    if (before.join("-") === "parent-child") {
      return byGender(to.gender, "зять", "невестка");
    }
    const ofBlood = describeBlood(before, people[people.length - 2] ?? to);
    return ofBlood ? `супруг(а) (${ofBlood})` : null;
  }

  return null;
}

function siblingLabel(graph: IndexedGraph, from: PersonDTO, to: PersonDTO) {
  const parents = (id: string, gender: PersonDTO["gender"]) =>
    (graph.parentsOf.get(id) ?? []).filter(p => graph.byId.get(p)?.gender === gender);
  const compare = (gender: PersonDTO["gender"]) => {
    const a = parents(from.id, gender);
    const b = parents(to.id, gender);
    if (a.length !== 1 || b.length !== 1) return "unknown";
    return a[0] === b[0] ? "same" : "different";
  };
  const father = compare("male");
  const mother = compare("female");
  const word = byGender(to.gender, "брат", "сестра");
  if (father === "same" && mother === "same") return byGender(to.gender, "родной брат", "родная сестра");
  if (father === "same" && mother === "different") return word + " по отцу";
  if (mother === "same" && father === "different") return word + " по матери";
  return word;
}

/**
 * Ключ линии без «вершины»: путь через деда и тот же путь через бабушку —
 * одна линия родства, а не две.
 */
function lineKey(relation: string, steps: Array<{ id: string; via: KinStepType | null }>): string {
  const types = steps.slice(1).map((step) => step.via);
  if (types.join("-") === "child-parent") return relation;
  const turn = types.indexOf("child");
  const apex = turn > 0 && types.slice(0, turn).every((type) => type === "parent") ? turn : -1;
  return `${relation}|${steps
    .map((step, index) => (index === apex ? "*" : step.id))
    .join(">")}`;
}

function viaWord(type: KinStepType, person: PersonDTO): string {
  if (type === "parent") return byGender(person.gender, "отец", "мать");
  if (type === "child") return byGender(person.gender, "сын", "дочь");
  return byGender(person.gender, "муж", "жена");
}

export function findKinship(
  graph: KinGraph,
  fromId: string,
  toId: string,
): KinshipResult | { error: string } {
  const indexed = indexGraph(graph);
  const from = indexed.byId.get(fromId);
  const to = indexed.byId.get(toId);
  if (!from || !to) return { error: "Человек не найден" };
  if (fromId === toId) {
    return {
      from,
      to,
      relation: "этот же человек",
      sentence: "Вы указали одного и того же человека.",
      steps: [{ person: from, via: null }],
    };
  }

  const end = shortestPath(indexed, fromId, toId);
  if (!end) {
    return {
      error:
        "В древе нет цепочки между ними. Часто не хватает общих родителей или брака.",
    };
  }

  const { relation, steps } = labelPath(indexed, from, to, unwind(end));
  return {
    from,
    to,
    relation,
    sentence: `${formatFio(from)} → ${formatFio(to)} — ${relation}.`,
    steps,
  };
}

export function stepCaption(step: KinshipStep): string | null {
  if (!step.via) return null;
  return viaWord(step.via, step.person);
}

export type KinshipPath = {
  relation: string;
  steps: KinshipStep[];
};

export type MultiKinshipResult = {
  from: PersonDTO;
  to: PersonDTO;
  primary: KinshipPath;
  alternates: KinshipPath[];
};

export type KinshipLookup = KinshipResult & {
  alternates: KinshipPath[];
};

export type DoubledAncestor = {
  person: PersonDTO;
  pathCount: number;
};

const MAX_PATH_STEPS = 8;
const MAX_PATHS = 6;
const MAX_INSPECTED = 50_000;

function labelPath(
  indexed: IndexedGraph,
  from: PersonDTO,
  to: PersonDTO,
  raw: Array<{ id: string; via: KinStepType | null }>,
): KinshipPath {
  const steps: KinshipStep[] = raw.map((item) => ({
    person: indexed.byId.get(item.id)!,
    via: item.via,
  }));
  const types = raw.slice(1).map((item) => item.via!);
  const pattern = types.join("-");
  const relation = pattern === "parent-child"
    ? siblingLabel(indexed, from, to)
    : pattern === "child-parent"
      ? byGender(to.gender, "отец общего ребёнка", "мать общего ребёнка")
      : describeBlood(types, to) ??
        inLawRelation(types, from, to, steps.map(step => step.person)) ??
        `цепочка связей (${types.length})`;
  return { relation, steps };
}

// Ищем линии по родителям отдельно. Брак не исключает общего предка.
function ancestorPaths(graph: IndexedGraph, start: string) {
  const paths = new Map<string, string[][]>();
  const queue = [[start]];
  for (let i = 0; i < queue.length; i++) {
    const path = queue[i];
    const id = path[path.length - 1];
    const routes = paths.get(id) ?? [];
    if (routes.length >= MAX_PATHS) continue;
    routes.push(path);
    paths.set(id, routes);
    for (const parent of graph.parentsOf.get(id) ?? []) {
      if (queue.length < MAX_INSPECTED && !path.includes(parent)) queue.push([...path, parent]);
    }
  }
  return paths;
}

function sharedAncestorPaths(graph: IndexedGraph, from: string, to: string) {
  const left = ancestorPaths(graph, from);
  const right = ancestorPaths(graph, to);
  const paths: string[][] = [];
  let checked = 0;
  outer: for (const [ancestor, routes] of left) {
    for (const a of routes) {
      for (const b of right.get(ancestor) ?? []) {
        if (++checked > MAX_INSPECTED) break outer;
        const ids = [...a, ...b.slice(0, -1).reverse()];
        if (new Set(ids).size !== ids.length) continue;
        paths.push(ids);
        if (paths.length >= MAX_INSPECTED) break outer;
      }
    }
  }
  return paths.sort((a,b) => a.length - b.length).map(ids =>
    ids.map((id, i): {id: string; via: KinStepType | null} => ({
      id, via: i === 0 ? null : graph.parentsOf.get(ids[i-1])?.includes(id) ? "parent" : "child",
    })));
}

function pathSequenceKey(ids: string[]): string {
  return ids.join(">");
}

function pathSetKey(ids: string[]): string {
  return [...ids].sort().join(">");
}

function collectSimplePaths(
  indexed: IndexedGraph,
  fromId: string,
  toId: string,
): Array<Array<{ id: string; via: KinStepType | null }>> {
  type State = {
    ids: string[];
    vias: Array<KinStepType | null>;
  };
  const queue: State[] = [{ ids: [fromId], vias: [null] }];
  const found: Array<Array<{ id: string; via: KinStepType | null }>> = [];
  const seenSeq = new Set<string>();
  const seenSet = new Set<string>();
  let inspected = 0;

  while (inspected < queue.length && found.length < MAX_PATHS) {
    const current = queue[inspected++];
    const lastId = current.ids[current.ids.length - 1];
    const steps = current.ids.length - 1;

    if (steps > 0 && lastId === toId) {
      const seq = pathSequenceKey(current.ids);
      const set = pathSetKey(current.ids);
      if (seenSeq.has(seq) || seenSet.has(set)) continue;
      seenSeq.add(seq);
      seenSet.add(set);
      found.push(
        current.ids.map((id, index) => ({ id, via: current.vias[index] })),
      );
      continue;
    }

    if (steps >= MAX_PATH_STEPS) continue;
    const inPath = new Set(current.ids);
    for (const next of neighbors(indexed, lastId)) {
      if (queue.length >= MAX_INSPECTED) break;
      if (inPath.has(next.id)) continue;
      queue.push({
        ids: [...current.ids, next.id],
        vias: [...current.vias, next.type],
      });
    }
  }

  return found;
}

/**
 * Путь-«крюк»: двое несоседних людей в нём связаны напрямую. Например,
 * «я → отец → его жена», когда жена отца — моя мать: это не отдельная линия
 * родства, а обход прямой связи, и называть его «мачехой» нельзя.
 */
function hasShortcut(graph: IndexedGraph, ids: string[]): boolean {
  for (let i = 0; i < ids.length; i += 1) {
    const direct = new Set([
      ...(graph.parentsOf.get(ids[i]) ?? []),
      ...(graph.childrenOf.get(ids[i]) ?? []),
      ...(graph.spousesOf.get(ids[i]) ?? []),
    ]);
    for (let j = i + 2; j < ids.length; j += 1) {
      if (direct.has(ids[j])) return true;
    }
  }
  return false;
}

export function findAllKinshipPaths(
  graph: KinGraph,
  fromId: string,
  toId: string,
): MultiKinshipResult | { error: string } {
  const primaryResult = findKinship(graph, fromId, toId);
  if ("error" in primaryResult) return primaryResult;

  const primary: KinshipPath = {
    relation: primaryResult.relation,
    steps: primaryResult.steps,
  };
  if (fromId === toId) {
    return {
      from: primaryResult.from,
      to: primaryResult.to,
      primary,
      alternates: [],
    };
  }

  const indexed = indexGraph(graph);
  const primaryKey = pathSequenceKey(primary.steps.map((step) => step.person.id));
  const primarySet = pathSetKey(primary.steps.map((step) => step.person.id));
  const alternates: KinshipPath[] = [];
  const asRaw = (path: KinshipPath) =>
    path.steps.map((step) => ({ id: step.person.id, via: step.via }));
  const seenLines = new Set([lineKey(primary.relation, asRaw(primary))]);

  const bloodPaths = sharedAncestorPaths(indexed, fromId, toId);
  const otherPaths = collectSimplePaths(indexed, fromId, toId)
    .filter(path => !hasShortcut(indexed, path.map(step => step.id)));
  for (const raw of [...bloodPaths, ...otherPaths]) {
    const ids = raw.map((item) => item.id);

    if (pathSequenceKey(ids) === primaryKey || pathSetKey(ids) === primarySet) {
      continue;
    }
    const path = labelPath(indexed, primaryResult.from, primaryResult.to, raw);
    const key = lineKey(path.relation, raw);
    if (seenLines.has(key)) continue;
    seenLines.add(key);
    alternates.push(path);
    if (alternates.length >= MAX_PATHS - 1) break;
  }

  return {
    from: primaryResult.from,
    to: primaryResult.to,
    primary,
    alternates,
  };
}

export function findDoubledAncestors(
  graph: KinGraph,
  personId: string,
): DoubledAncestor[] {
  const indexed = indexGraph(graph);
  const start = indexed.byId.get(personId);
  if (!start) return [];

  const pathCounts = new Map<string, number>();
  let inspected = 0;

  function walk(id: string, depth: number, visiting: Set<string>) {
    if (inspected >= MAX_INSPECTED || depth >= MAX_PATH_STEPS) return;
    for (const parentId of indexed.parentsOf.get(id) ?? []) {
      inspected += 1;
      if (inspected >= MAX_INSPECTED) return;
      if (visiting.has(parentId)) continue;
      pathCounts.set(parentId, (pathCounts.get(parentId) ?? 0) + 1);
      visiting.add(parentId);
      walk(parentId, depth + 1, visiting);
      visiting.delete(parentId);
    }
  }

  walk(personId, 0, new Set([personId]));

  return [...pathCounts.entries()]
    .filter(([, pathCount]) => pathCount > 1)
    .map(([id, pathCount]) => {
      const person = indexed.byId.get(id);
      return person ? { person, pathCount } : null;
    })
    .filter((item): item is DoubledAncestor => Boolean(item))
    .sort((a, b) => b.pathCount - a.pathCount || a.person.firstName.localeCompare(b.person.firstName, "ru"));
}
