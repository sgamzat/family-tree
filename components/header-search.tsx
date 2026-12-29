"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { PAGE_SIZE, type SearchScope } from "@/lib/person-search";
import { PersonTile } from "@/components/person-tile";
import { usePersonSearch } from "@/lib/use-person-search";

/** Короткий поиск в шапке: на компьютере он всегда под рукой. */
export function HeaderSearch({ onSelect }: { onSelect?: () => void }) {
  const resultsId = useId();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [scope, setScope] = useState<SearchScope>("all");
  const field = useRef<HTMLInputElement>(null);
  const { hits, loading, total, error } = usePersonSearch({ query, scope, offset, enabled: open });
  function choose(id: string) {
    setOpen(false);
    setQuery("");
    setOffset(0);
    setScope("all");
    onSelect?.();
    router.push(`/people/${id}`);
  }
  function changePage(next: number) {
    field.current?.focus({ preventScroll: true });
    setOffset(next);
  }
  const showList = open && query.trim().length >= 2;

  return (
    <div
      className={onSelect ? "picker" : "header-search picker"}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <label className="header-search-field">
        <span className="sr-only">Поиск человека</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          aria-controls={showList ? resultsId : undefined}
          ref={field}
          maxLength={120}
          placeholder={scope === "surname" ? "Фамилия" : scope === "clan" ? "Название тухума" : "Имя, фамилия или тухум"}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setOffset(0);
            if (!event.target.value.trim()) setScope("all");
            setQuery(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
            if (event.key !== "Enter") return;
            event.preventDefault();
            setOpen(true);
            if (total === 1 && hits[0]) choose(hits[0].id);
            else document.getElementById(resultsId)?.querySelector<HTMLButtonElement>(".search-people button")?.focus();
          }}
        />
      </label>
      {showList ? (
        <div id={resultsId} className="picker-results header-search-results" aria-label="Результаты поиска" role="region">
          <div className="search-filters" onMouseDown={event => event.preventDefault()} role="group" aria-label="Область поиска">
            {(["all", "surname", "clan"] as const).map(value => (
              <button key={value} type="button" aria-pressed={scope === value}
                onClick={() => { setScope(value); changePage(0); }}>
                {{ all: "Все", surname: "Фамилия", clan: "Тухум" }[value]}
              </button>
            ))}
          </div>
          <p role="status" className="px-1 text-sm text-[var(--muted)]">
            {loading ? "Ищем…" : error ? "Не удалось выполнить поиск. Попробуйте ещё раз."
              : !total ? "Совпадений нет. Попробуйте другую часть имени или смените фильтр."
              : total > PAGE_SIZE ? `${offset + 1}–${offset + hits.length} из ${total}`
              : `Найдено: ${total}`}
            {scope === "all" && total > 1 && !/\d{4}/.test(query) ? " · Уточните год рождения" : ""}
          </p>
          <div key={offset} className="search-people grid gap-2">
            {hits.map(hit => <PersonTile key={hit.id} person={hit} onClick={() => choose(hit.id)} />)}
          </div>
          {total > PAGE_SIZE && (
            <div className="search-filters" onMouseDown={event => event.preventDefault()}>
              <button type="button" disabled={!offset} onClick={() => changePage(offset - PAGE_SIZE)}>← Назад</button>
              <button type="button" disabled={offset + PAGE_SIZE >= total}
                onClick={() => changePage(offset + PAGE_SIZE)}>Далее →</button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function MobileSearch() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="site-search-icon" aria-label="Поиск человека"
        aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
      </button>
      <dialog ref={dialog} className="mobile-search" aria-label="Поиск человека"
        onClick={event => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}>
        <div>
          <HeaderSearch onSelect={() => dialog.current?.close()} />
          <button type="button" aria-label="Закрыть поиск" onClick={() => dialog.current?.close()}>×</button>
        </div>
      </dialog>
    </>
  );
}
