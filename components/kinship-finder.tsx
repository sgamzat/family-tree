"use client";

import Link from "next/link";
import { KinshipLines } from "@/components/kinship-lines";
import { useEffect, useState } from "react";
import { PersonPicker } from "@/components/person-picker";
import { PersonTile } from "@/components/person-tile";
import { api } from "@/lib/api";
import type { PersonDTO } from "@/lib/names";
import {
  stepCaption,
  type KinshipLookup,
  type KinshipStep,
} from "@/lib/kinship";

function KinshipPathView({
  from,
  to,
  relation,
  steps,
}: {
  from: PersonDTO;
  to: PersonDTO;
  relation: string;
  steps: KinshipStep[];
}) {
  return (
    <div className="grid gap-3 rounded-2xl border border-[var(--line)] bg-white p-4">
      <p className="text-lg font-semibold">{relation}</p>
      <ol className="grid gap-2">
        {steps.map((step, index) => (
          <li key={`${step.person.id}-${index}`} className="grid gap-1">
            {step.via ? (
              <span className="text-xs uppercase tracking-wide text-[var(--muted)]">
                ↓ {stepCaption(step)}
              </span>
            ) : null}
            <PersonTile
              person={step.person}
              href={`/people/${step.person.id}`}
              current={step.person.id === from.id || step.person.id === to.id}
            />
          </li>
        ))}
      </ol>
    </div>
  );
}

export function KinshipFinder({
  initialLine = 0,
  initialFrom,
  initialTo,
}: {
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
      {loading ? <p className="text-sm text-[var(--muted)]">Ищем связь…</p> : null}
      {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}
      {result && line ? (
        <div className="grid gap-4">
          <KinshipLines lines={lines} index={index} onChange={setChoice} />
          <Link href={`/people/${result.from.id}?kin=${result.to.id}&line=${index}`}
            className="btn-secondary text-center">Показать на древе</Link>
          <KinshipPathView from={result.from} to={result.to} relation={line.relation} steps={line.steps} />
        </div>
      ) : null}
    </div>
  );
}
