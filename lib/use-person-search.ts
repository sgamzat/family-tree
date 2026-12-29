"use client";

import { useEffect, useState } from "react";
import type { Gender, SearchHit } from "@/lib/names";
import type { SearchScope } from "@/lib/person-search";
import { api } from "@/lib/api";

export function usePersonSearch(options: {
  query?: string;
  offset?: number;
  scope?: SearchScope;
  lastName?: string;
  firstName?: string;
  patronymic?: string;
  gender?: Gender;
  excludeIds?: string[];
  nearId?: string;
  role?: string;
  enabled?: boolean;
  /** Подбор кандидатов при вводе родственника: главное — имя, остальное только поднимает в списке. */
  match?: boolean;
}) {
  const query = options.query ?? "";
  const offset = options.offset ?? 0;
  const scope = options.scope ?? "all";
  const lastName = options.lastName ?? "";
  const firstName = options.firstName ?? "";
  const patronymic = options.patronymic ?? "";
  const gender = options.gender;
  const excludeKey = (options.excludeIds ?? []).join(",");
  const nearId = options.nearId ?? "";
  const role = options.role ?? "";
  const enabled = options.enabled ?? true;
  const match = options.match ?? false;
  const hasQuery =
    enabled &&
    (match
      ? firstName.trim().length >= 2
      : query.trim().length >= 2 ||
        lastName.trim().length >= 2 ||
        firstName.trim().length >= 2 ||
        patronymic.trim().length >= 2);
  const requestKey = [
    query, offset, scope,
    lastName,
    firstName,
    patronymic,
    gender ?? "",
    excludeKey,
    nearId,
    role,
    match ? "match" : "",
  ].join("|");

  const [result, setResult] = useState<{ key: string; hits: SearchHit[]; total?: number; error?: boolean }>({
    key: "",
    hits: [],
  });

  useEffect(() => {
    if (!hasQuery) return;

    const params = new URLSearchParams();
    if (offset) params.set("offset", String(offset));
    if (scope !== "all") params.set("scope", scope);
    if (query) params.set("q", query);
    if (lastName) params.set("lastName", lastName);
    if (firstName) params.set("firstName", firstName);
    if (patronymic) params.set("patronymic", patronymic);
    if (gender) params.set("gender", gender);
    if (nearId) params.set("near", nearId);
    if (role) params.set("role", role);
    if (match) params.set("match", "1");
    for (const id of excludeKey.split(",").filter(Boolean)) {
      params.append("exclude", id);
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const data = await api<{ people: SearchHit[]; total?: number }>(
          `/api/people?${params.toString()}`, { signal: controller.signal },
        );
        if (!controller.signal.aborted) setResult({ key: requestKey, hits: data.people, total: data.total });
      } catch {
        if (!controller.signal.aborted) setResult({ key: requestKey, hits: [], error: true });
      }
    }, 200);

    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [
    hasQuery,
    requestKey,
    query, offset, scope,
    lastName,
    firstName,
    patronymic,
    gender,
    excludeKey,
    nearId,
    role,
    match,
  ]);

  const ready = result.key === requestKey;
  return {
    total: hasQuery && ready ? result.total ?? result.hits.length : 0,
    error: ready && result.error,
    hits: hasQuery && ready ? result.hits : [],
    loading: hasQuery && !ready,
  };
}
