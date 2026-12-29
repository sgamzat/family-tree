"use client";

import Link from "next/link";
import { KinshipLines } from "@/components/kinship-lines";
import { useEffect, useState } from "react";
import { PersonPicker } from "@/components/person-picker";
import { KinshipDiagram } from "@/components/kinship-diagram";
import { kinshipTitle } from "@/lib/kinship-view";
import { api } from "@/lib/api";
import type { PersonDTO } from "@/lib/names";
import type { KinshipLookup } from "@/lib/kinship";

export function KinshipFinder({
  myId,
  initialLine = 0,
  initialFrom,
  initialTo,
}: {
  myId?: string | null;
  initialLine?: number;
  initialFrom?: PersonDTO | null;
  initialTo?: PersonDTO | null;
}) {
  const [from, setFrom] = useState<PersonDTO | null>(initialFrom ?? null);
  const [to, setTo] = useState<PersonDTO | null>(initialTo ?? null);
  const [result, setResult] = useState<KinshipLookup | null>(null);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState(initialLine);
  const loading = Boolean(from && to && !result && !error);

  function resetResult() {
    setChoice(0);
    setResult(null);
    setError("");
  }

  useEffect(() => {
    if (!from || !to) return;
    const fromId = from.id;
    const toId = to.id;
    let cancelled = false;
    void api<KinshipLookup | { error: string }>(
      `/api/kinship?from=${fromId}&to=${toId}`,
    )
      .then((data) => {
        if (cancelled) return;
        if ("error" in data && data.error) {
          setError(data.error);
          return;
        }
        setResult(data as KinshipLookup);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Не удалось найти связь");
      });

    return () => {
      cancelled = true;
    };
  }, [from, to]);

  const lines = result && result.from.id === from?.id && result.to.id === to?.id
    ? [result, ...result.alternates] : [];
  const index = lines[choice] ? choice : 0;
  const line = lines[index];

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2">
      <PersonPicker
        label="Для кого"
        value={from}
        onChange={person => { resetResult(); setFrom(person); }}
        excludeId={to?.id}
      />
      <PersonPicker
        label="Кем приходится"
        value={to}
        onChange={person => { resetResult(); setTo(person); }}
        excludeId={from?.id}
      />
      </div>
      {loading ? <p className="text-sm text-[var(--muted)]">Ищем связь…</p> : null}
      {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}
      {result && line ? (
        <section className="kd-panel">
          <h2 aria-live="polite">{kinshipTitle(line, myId)}</h2>
          <div className="kd-actions">
          <KinshipLines lines={lines} index={index} onChange={setChoice} />
          <Link href={`/people/${result.from.id}?kin=${result.to.id}&line=${index}`}
            className="btn-secondary text-center">Показать на древе</Link>
          </div>
          <KinshipDiagram path={line} myId={myId} />
        </section>
      ) : null}
    </div>
  );
}
