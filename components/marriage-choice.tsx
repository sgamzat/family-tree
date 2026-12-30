"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { RelationRole } from "@/lib/names";

type Preview = { id?: string; name: string; checked?: boolean; married?: boolean };

export function useMarriageChoice(personId: string, role: RelationRole, relativeId = "", second = "", newParent = false) {
  const relevant = personId && role !== "spouse" && (role !== "child" || relativeId || second || newParent);
  const query = relevant ? new URLSearchParams({personId, role, relativeId, second, newParent: newParent ? "1" : "0"}).toString() : "";
  const [state, setState] = useState<{query:string; preview:Preview | null; error?:boolean}>();
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    api<{preview:Preview | null}>(`/api/relations?${query}`, {signal: controller.signal})
      .then(({preview}) => {
        if (!controller.signal.aborted) setState({query,preview});
      }).catch(() => {
        if (!controller.signal.aborted) setState({query,preview:null,error:true});
      });
    return () => controller.abort();
  }, [query,retry]);
  const result = query && state?.query === query ? state : null;
  const preview = result?.preview;
  const choiceKey = JSON.stringify([personId,role,role === "child" ? "" : relativeId,preview?.id]);
  const checked = choices[choiceKey] ?? !!preview?.checked;
  const control = !query ? null : !result ? <p>Проверяем связи родителей…</p> :
    result.error ? <button className="quiet-link" type="button" onClick={() => {
      setState(undefined);
      setRetry(n => n + 1);
    }}>Не удалось проверить связи. Повторить</button> :
    preview?.married ? <p className="person-form-hint">Родители уже указаны супругами.</p> :
    preview?.id ? (
      <label className="marriage-choice">
        <input type="checkbox" checked={checked} onChange={event => {
          const value = event.target.checked;
          setChoices(previous => ({...previous, [choiceKey]: value}));
        }} />
        <span>Указать родителей как супругов
          {preview.name && <small>Второй родитель · {preview.name}</small>}
          <small>{checked ? "В древе появится супружеская связь." : "Сохранится только родительство."}</small>
        </span>
      </label>
    ) : null;
  return {
    control,
    alreadyMarried: !!preview?.married,
    pending: !!query && (!result || !!result.error),
    fields: preview?.id ? {marriageWith: preview.id, markMarried: checked} : {},
  };
}
