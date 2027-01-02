"use client";

import { PersonPicker } from "@/components/person-picker";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { formatFio, searchHitCaption, type PersonDTO, type SearchHit } from "@/lib/names";

type Pair = {
  a: SearchHit;
  b: SearchHit;
  reasons: string[];
};

function Card({ person }: { person: SearchHit }) {
  const details = searchHitCaption(person);
  return (
    <div className="min-w-0">
      <Link href={`/people/${person.id}`} className="font-medium leading-snug">
        {formatFio(person)}
      </Link>
      {person.lakName && <p lang="lbe">{person.lakName}</p>}
      {person.sourceNote && <p className="text-sm">{person.sourceNote}</p>}
      {details ? (
        <p className="text-sm text-[var(--muted)]">{details}</p>
      ) : null}
    </div>
  );
}

export function DuplicatesBoard({ owner, keeper }: { owner: boolean; keeper: boolean }) {
  type History = { id: string; title: string; createdAt: string };
  const [history, setHistory] = useState<History[]>([]);
  const [first, setFirst] = useState<PersonDTO | null>(null);
  const [second, setSecond] = useState<PersonDTO | null>(null);
  const [message, setMessage] = useState("");
  const [pairs, setPairs] = useState<Pair[] | null>(keeper ? null : []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!keeper) return;
    const controller = new AbortController();
    const { signal } = controller;
    api<{ pairs: Pair[]; history: History[] }>("/api/duplicates", { signal })
      .then(data => {
        if (signal.aborted) return;
        setPairs(data.pairs);
        setHistory(data.history);
      })
      .catch(err => {
        if (signal.aborted) return;
        setError(err instanceof Error ? err.message : "Не удалось загрузить");
        setPairs([]);
      });
    return () => controller.abort();
  }, [keeper, revision]);

  async function submit(prompt: string, body: Record<string, string>) {
    if (!window.confirm(prompt)) return;
    setBusy("pending");
    setMessage("");
    setError("");
    try {
      const result = await api<{ pending?: boolean }>("/api/duplicates", {
        method: "POST", body: JSON.stringify(body),
      });
      setFirst(null);
      setSecond(null);
      setRevision(value => value + 1);
      setMessage(result.pending ? "Заявка отправлена владельцу." :
        body.action === "undo" ? "Обе карточки восстановлены." :
        body.action === "distinct" ? "Эта пара больше не появится в списке." : "Карточки объединены.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось выполнить действие");
    } finally {
      setBusy("");
    }
  }

  function merge(keep: PersonDTO, drop: PersonDTO) {
    const label = (p: PersonDTO) => [formatFio(p), p.lakName, p.birthYear].filter(Boolean).join(" · ");
    return submit(owner ? `Оставить «${label(keep)}» и перенести связи из «${label(drop)}»? При расхождениях приоритет у первой карточки.`
      : "Отправить владельцу предложение об объединении?", {
        action: "merge", keepId: keep.id, dropId: drop.id,
      });
  }

  if (pairs === null) {
    return <p className="text-sm text-[var(--muted)]">Ищем похожие карточки…</p>;
  }

  return (
    <div className="grid gap-4">
      <details open={!keeper} className="rounded-2xl border border-[var(--line)] p-4">
        <summary className="cursor-pointer">Выбрать две карточки вручную</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <PersonPicker label={owner ? "Оставить" : "Первая карточка"} value={first} onChange={setFirst} excludeId={second?.id} />
          <PersonPicker label="Вторая карточка" value={second} onChange={setSecond} excludeId={first?.id} />
          {first && second && <button className="btn-secondary" disabled={!!busy}
            onClick={() => merge(first, second)}>{owner ? "Объединить" : "Сообщить владельцу"}</button>}
        </div>
      </details>
      {history.length > 0 && <details>
        <summary className="cursor-pointer">История объединений ({history.length})</summary>
        <p className="admin-meta">При конфликте с последующими правками отмена остановится.</p>
        {history.map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>{new Date(row.createdAt).toLocaleString("ru-RU")} · {row.title}</span>
          <button className="btn-secondary" disabled={!!busy} onClick={() =>
            submit("Восстановить обе карточки и прежние связи?", {action:"undo", id:row.id})}>Отменить объединение</button>
        </div>)}
      </details>}
      {message && <p role="status">{message}</p>}
      {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}
      {!keeper ? null : pairs.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">
          Подходящих совпадений пока нет.
        </p>
      ) : (
        pairs.map((pair) => (
          <div
            key={`${pair.a.id}-${pair.b.id}`}
            className="grid gap-3 rounded-2xl border border-[var(--line)] bg-white p-3"
          >
            <p className="text-xs text-[var(--muted)]">{pair.reasons.join(" · ")}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-2">
                <Card person={pair.a} />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={Boolean(busy)}
                  onClick={() => merge(pair.a, pair.b)}
                >
                  {owner ? "Оставить эту карточку" : "Предложить оставить"}
                </button>
              </div>
              <div className="grid gap-2">
                <Card person={pair.b} />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={Boolean(busy)}
                  onClick={() => merge(pair.b, pair.a)}
                >
                  {owner ? "Оставить эту карточку" : "Предложить оставить"}
                </button>
              </div>
            </div>
            {owner && <button className="quiet-link" disabled={!!busy}
              onClick={() => submit("Исключить эту пару из совпадений?", {
                action:"distinct", keepId:pair.a.id, dropId:pair.b.id,
              })}>Это разные люди</button>}
          </div>
        ))
      )}
    </div>
  );
}
