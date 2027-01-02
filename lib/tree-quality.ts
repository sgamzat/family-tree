type Person = {
  id: string;
  gender: string;
  birthYear: number | null;
  deathYear: number | null;
};
type Issue = { message: string; ids: string[] };

// Два итеративных обхода выделяют только участников циклов.
// Общие предки и потомки за пределами цикла в отчёт не попадают.
function cycles(children: Map<string, string[]>, parents: Map<string, string[]>) {
  const seen = new Set<string>();
  const order: string[] = [];
  for (const id of children.keys()) {
    if (seen.has(id)) continue;
    const stack = [{ id, exit: false }];
    while (stack.length) {
      const current = stack.pop()!;
      if (current.exit) {
        order.push(current.id);
      } else if (!seen.has(current.id)) {
        seen.add(current.id);
        stack.push({ id: current.id, exit: true });
        for (const child of children.get(current.id) ?? []) stack.push({ id: child, exit: false });
      }
    }
  }
  seen.clear();
  const groups: string[][] = [];
  for (const id of order.reverse()) {
    if (seen.has(id)) continue;
    const group: string[] = [];
    const stack = [id];
    while (stack.length) {
      const next = stack.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      group.push(next);
      for (const parent of parents.get(next) ?? []) stack.push(parent);
    }
    if (group.length > 1) groups.push(group);
  }
  return groups;
}

export function treeQuality(
  people: Person[],
  links: { parentId: string; childId: string }[],
  marriages: { personAId: string; personBId: string }[],
  year: number,
) {
  const relations: Issue[] = [], dates: Issue[] = [], isolated: Issue[] = [];
  const records = new Map(people.map(p => [p.id, p]));
  const parents = new Map<string, string[]>(), children = new Map<string, string[]>();
  const connected = new Set<string>();
  let comparable = 0;
  for (const { personAId: a, personBId: b } of marriages) {
    if (a === b) relations.push({ message: "Человек указан собственным супругом", ids: [a] });
    connected.add(a);
    connected.add(b);
  }
  for (const { parentId, childId } of links) {
    const parent = records.get(parentId), child = records.get(childId);
    if (!parent || !child) continue;
    connected.add(parentId);
    connected.add(childId);
    if (parentId === childId) {
      relations.push({ message: "Человек указан собственным родителем", ids: [childId] });
      continue;
    }
    if (!parents.has(childId)) parents.set(childId, []);
    if (!children.has(parentId)) children.set(parentId, []);
    parents.get(childId)!.push(parentId);
    children.get(parentId)!.push(childId);
    if (child.birthYear === null) continue;
    const father = parent.gender === "male";
    const role = father ? "отца" : "матери";
    const ids = [childId, parentId];
    if (parent.birthYear !== null) {
      comparable++;
      const gap = child.birthYear - parent.birthYear;
      if (gap < 13 || gap > 70) {
        dates.push({ ids, message: `Сверьте годы рождения ребёнка (${child.birthYear}) и ${role} (${parent.birthYear})` });
      }
    }
    // При точности до года ребёнок может родиться в году, следующем за смертью отца.
    if (parent.deathYear !== null && child.birthYear > parent.deathYear + (father ? 1 : 0)) {
      dates.push({ ids, message: `Год рождения ребёнка (${child.birthYear}) позже года смерти ${role} (${parent.deathYear})` });
    }
  }
  for (const ids of cycles(children, parents)) {
    relations.push({ ids, message: "По цепочке родителей можно вернуться к тому же человеку" });
  }
  for (const { id, birthYear, deathYear } of people) {
    const family = parents.get(id) ?? [];
    for (const gender of ["male", "female"]) {
      const ids = family.filter(key => records.get(key)?.gender === gender);
      if (ids.length > 1) relations.push({
        ids: [id, ...ids], message: gender === "male" ? "Указано несколько отцов" : "Указано несколько матерей",
      });
    }
    if (birthYear !== null && deathYear !== null && deathYear < birthYear)
      dates.push({ ids: [id], message: `Год смерти (${deathYear}) раньше года рождения (${birthYear})` });
    if ((birthYear ?? 0) > year || (deathYear ?? 0) > year)
      dates.push({ ids: [id], message: "Указан будущий год рождения или смерти" });
    if (!connected.has(id)) isolated.push({ ids: [id], message: "Нет связей с родителями, детьми или супругами" });
  }
  return { relations, dates, isolated, comparable };
}
