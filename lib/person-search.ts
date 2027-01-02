import { maleLastName, nameVariants, normalizeName, type ClanDTO, type PersonDTO } from "@/lib/names";
import type { IndexedGraph } from "@/lib/graph";

export type SearchScope = "all" | "surname" | "clan";
export const PAGE_SIZE = 8;

function words(text: string) {
  return normalizeName(text).split(/[\s,.-]+/u).filter(Boolean);
}

// Тухум по ближайшему основателю в отцовской линии. Заявка относится только к самому человеку.
export function clanLookup(graph: IndexedGraph, clans: ClanDTO[]) {
  const founders = new Map<string, ClanDTO>();
  const byId = new Map(clans.map(c => [c.id, c]));
  for (const clan of clans) {
    if (clan.founderId && !founders.has(clan.founderId)) founders.set(clan.founderId, clan);
  }
  return (person: PersonDTO) => {
    let current: PersonDTO | undefined = person;
    const visited = new Set<string>();
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      const clan = founders.get(current.id);
      if (clan) return clan;
      const father: string | undefined = graph.parentsOf.get(current.id)?.find(id => graph.byId.get(id)?.gender === "male");
      current = father ? graph.byId.get(father) : undefined;
    }
    return byId.get(person.claimedClanId ?? "");
  };
}

export function searchScore(query: string, scope: SearchScope = "all") {
  const tokens = words(query).map(word => ({ word, variants: nameVariants(word) }));
  return (person: PersonDTO, clan = "") => {
    if (!tokens.length) return -1;
    const first = [...words(person.firstName), ...words(person.lakName ?? "")];
    const surname = words(person.lastName);
    const rest = [...words(person.patronymic), ...person.aliases.flatMap(words)];
    const group = words(clan);
    let score = 0;
    for (const { word, variants } of tokens) {
      if (scope === "all" && /^\d{4}$/.test(word)) {
        if (person.birthYear !== Number(word)) return -1;
        continue;
      }
      let best = -1;
      if (scope !== "clan") {
        for (const value of surname) {
          if (value === word) best = 90;
          else if (maleLastName(value) === maleLastName(word)) best = Math.max(best, 85);
          else if (value.startsWith(word)) best = Math.max(best, 45);
        }
      }
      if (scope === "all") {
        for (const value of first) {
          if (value === word) best = 110;
          else if (variants.includes(value)) best = Math.max(best, 95);
          else if (variants.some(v => value.startsWith(v))) best = Math.max(best, 55);
        }
        for (const value of rest) {
          if (variants.some(v => value.startsWith(v))) best = Math.max(best, value === word ? 75 : 35);
        }
      }
      if (scope !== "surname" && group.some(value => value.startsWith(word))) {
        best = Math.max(best, group.includes(word) ? 70 : 25);
      }
      if (best < 0) return -1;
      score += best;
    }
    return score;
  };
}
