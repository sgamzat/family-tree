"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { AddRelativeSheet } from "@/components/add-relative-sheet";
import { CensusStamp } from "@/components/census-stamp";
import { EditPersonSheet } from "@/components/edit-person-sheet";
import { TreeMap } from "@/components/family-tree";
import { KinshipBar } from "@/components/kinship-bar";
import { api } from "@/lib/api";
import {
  censusPathUp,
  generationWord,
  livingDescendantCount,
} from "@/lib/census";
import { indexGraph, type KinGraph } from "@/lib/graph";
import type { KinshipLookup, KinshipPath } from "@/lib/kinship";
import {
  formatFio,
  personYears,
  type FamilyDTO,
  type PersonDTO,
  type RelationRole,
} from "@/lib/names";
import {
  TREE_VIEWS,
  DEPTHS,
  generationOptions,
  generationSteps,
  tukhumPeople,
  type TreeView,
} from "@/lib/tree-views";
import { useTreeNavigation } from "@/components/tree-navigation";
import { useRouter } from "next/navigation";

function RelationRow({
  person,
  action,
  busy,
  onUnlink,
}: {
  person: PersonDTO;
  action: string;
  busy: boolean;
  onUnlink?: () => void;
}) {
  return (
    <div className="echo-rel">
      <Link href={`/people/${person.id}`}>{formatFio(person) || person.firstName}</Link>
      {onUnlink ? (
        <button type="button" className="unlink" disabled={busy} onClick={onUnlink}>
          {action}
        </button>
      ) : null}
    </div>
  );
}

export function TreeWorkspace({
  myId,
  family,
  graph,
  keeper = false,
  owner = false,
  canEdit = true,
  pendingRequest = null,
  initialLine = 0,
  kinWith = null,
  me = { loggedIn: false, isMe: false, canClaim: false },
  openRole = null,
  openEdit = false,
  initialView = null,
}: {
  myId?: string | null;
  family: FamilyDTO;
  graph: KinGraph;
  keeper?: boolean;
  /** Владелец удаляет сразу, остальные — заявкой на подтверждение. */
  owner?: boolean;
  /** false — только просмотр: кнопок правки нет. */
  canEdit?: boolean;
  /** Заявка на удаление или слияние этого человека, ждущая подтверждения. */
  pendingRequest?: { kind: string; requestedByName: string; reason: string } | null;
  /** Открыть сразу родство с этим человеком (ссылка «Показать на карте»). */
  initialLine?: number;
  kinWith?: PersonDTO | null;
  /** Связан ли этот человек с аккаунтом того, кто смотрит. */
  me?: { loggedIn: boolean; isMe: boolean; canClaim: boolean };
  /** Открыть сразу форму добавления родственника (ссылка с главной). */
  openRole?: RelationRole | null;
  openEdit?: boolean;
  /** С какой вкладки открыть (ссылка на тухум с главной). */
  initialView?: TreeView | null;
}) {
  const router = useRouter();
  const personId = family.person.id;

  const [pane, setPane] = useState<"tree" | "card">("tree");
  const navigation = useTreeNavigation();
  const { depth, setDepth, mode, setMode, go, previous, next } = navigation;
  const { detailId, setDetailId } = navigation;
  const fitRef = useRef<() => void>(null);
  const settings = useRef<HTMLDialogElement>(null);
  const [preset, setPreset] = useState<TreeView | null>(kinWith ? "all" : initialView);
  const view = preset ?? mode;
  function changeView(value: TreeView) {
    setPreset(null);
    setMode(value);
  }
  const [role, setRole] = useState<RelationRole | null>(openRole);
  const [sibling, setSibling] = useState(false);
  const [sheetRound, setSheetRound] = useState(0);
  const [editing, setEditing] = useState(openEdit);
  const [claimBusy, setClaimBusy] = useState(false);

  async function setItsMe(value: boolean) {
    setClaimBusy(true);
    setError("");
    try {
      await api("/api/me/person", {
        method: value ? "POST" : "DELETE",
        body: value ? JSON.stringify({ personId }) : undefined,
      });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить");
    } finally {
      setClaimBusy(false);
    }
  }
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const indexed = useMemo(() => indexGraph(graph), [graph]);
  const inCensus = family.person.inCensus1886;
  const pathUp = useMemo(
    () => (inCensus ? null : censusPathUp(indexed, personId)),
    [indexed, personId, inCensus],
  );
  const livingDown = useMemo(
    () => (inCensus ? livingDescendantCount(indexed, personId) : 0),
    [indexed, personId, inCensus],
  );
  const censusAncestor = pathUp ? pathUp[pathUp.length - 1] : null;

  const tukhum = useMemo(() => tukhumPeople(indexed, personId), [indexed, personId]);
  const tukhumRoot = indexed.byId.get(tukhum.rootId) ?? null;

  // --- Родство на карте -------------------------------------------------------
  const [kinOpen, setKinOpen] = useState(Boolean(kinWith));
  const [kinA, setKinA] = useState<PersonDTO | null>(kinWith ? family.person : null);
  const [kinB, setKinB] = useState<PersonDTO | null>(kinWith ?? null);
  const pairKey = kinOpen && kinA && kinB ? `${kinA.id}|${kinB.id}` : "";
  const [kinData, setKinData] = useState<{
    key: string;
    lines: KinshipPath[];
    error: string;
  }>({ key: "", lines: [], error: "" });
  const [lineChoice, setLineChoice] = useState({ key: pairKey, index: initialLine });
  if (lineChoice.key !== pairKey) setLineChoice({ key: pairKey, index: 0 });

  useEffect(() => {
    if (!pairKey) return;
    let cancelled = false;
    const [fromId, toId] = pairKey.split("|");
    api<KinshipLookup | { error: string }>(`/api/kinship?from=${fromId}&to=${toId}`)
      .then((result) => {
        if (cancelled) return;
        if ("error" in result) {
          setKinData({ key: pairKey, lines: [], error: result.error });
          return;
        }
        const lines = [
          { relation: result.relation, steps: result.steps },
          ...result.alternates,
        ];
        setKinData({ key: pairKey, lines, error: "" });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setKinData({
          key: pairKey,
          lines: [],
          error: err instanceof Error ? err.message : "Не удалось найти связь",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [pairKey]);

  const kinReady = kinData.key === pairKey;
  const kinLines = kinReady ? kinData.lines : [];
  const lineIndex = lineChoice.key === pairKey && kinLines[lineChoice.index] ? lineChoice.index : 0;
  const kinLine = kinLines[lineIndex] ?? null;
  const kinRoute = useMemo(
    () => kinLine?.steps.map((step) => ({ id: step.person.id, via: step.via })) ?? null,
    [kinLine],
  );
  // Временно показываем весь путь, даже если он выходит за границу поколений.
  const options = useMemo(
    () => generationOptions(indexed, personId, view, tukhum.people),
    [indexed, personId, view, tukhum],
  );
  const steps = generationSteps(options, depth);
  const filtered = view === "village" ? graph.people : steps.current.people;
  function chooseDepth(value: typeof DEPTHS[number]) {
    if (view === "village") changeView("close");
    setDepth(value);
  }
  const canExpand = view !== "village" && Boolean(steps.next);
  const limitHint = view === "tukhum" ? "Весь тухум" : "Все родные";
  const viewPeople = useMemo(() => {
    if (!kinRoute) return filtered;
    const people = new Map(filtered.map(person => [person.id, person]));
    for (const { id } of kinRoute) {
      const person = indexed.byId.get(id);
      if (person) people.set(id, person);
    }
    return [...people.values()];
  }, [filtered, kinRoute, indexed]);

  function pickForKinship(person: PersonDTO) {
    if (!kinA) {
      setKinA(person);
    } else if (person.id === kinA.id) {
      return;
    } else {
      setKinB(person);
    }
  }

  function openKinship(other: PersonDTO | null = null) {
    setKinOpen(true);
    if (other) {
      setKinA(family.person);
      setKinB(other.id === family.person.id ? null : other);
    }
  }

  const siblingParent = family.father ?? family.mother;
  const siblingFamily = siblingParent
    ? {
        ...family,
        person: siblingParent,
        spouses: [family.father, family.mother].filter(
          (person): person is PersonDTO =>
            person != null && person.id !== siblingParent.id,
        ),
        children: [family.person, ...family.siblings],
      }
    : family;

  const years = personYears(family.person);
  const clanHint = family.clan.computed
    ? `Тухум: ${family.clan.computed.name}`
    : family.clan.claimed
      ? `Тухум (пока по заявке): ${family.clan.claimed.name}`
      : "";

  async function unlink(nextRole: RelationRole, relative: PersonDTO) {
    const who = formatFio(relative) || relative.firstName;
    const labels: Record<RelationRole, string> = {
      father: "отца",
      mother: "мать",
      spouse: "супруга",
      child: "ребёнка",
    };
    if (!window.confirm(`Отвязать ${labels[nextRole]} ${who}? Сам человек останется в дереве.`)) {
      return;
    }
    setBusyId(relative.id);
    setError("");
    try {
      const params = new URLSearchParams({
        personId,
        role: nextRole,
        relativeId: relative.id,
      });
      await api(`/api/relations?${params.toString()}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отвязать");
    } finally {
      setBusyId("");
    }
  }

  const fullName = formatFio(family.person) || family.person.firstName;
  const self = myId ? indexed.byId.get(myId) : null;
  const relatives: [string, PersonDTO][] = [];
  if (family.father) relatives.push(["Отец", family.father]);
  if (family.mother) relatives.push(["Мать", family.mother]);
  for (const p of family.spouses) relatives.push([p.gender === "male" ? "Супруг" : "Супруга", p]);
  for (const p of family.children) relatives.push([p.gender === "male" ? "Сын" : "Дочь", p]);
  for (const p of family.siblings) relatives.push([p.gender === "male" ? "Брат" : "Сестра", p]);

  const familyList = (
    <section className="person-family">
      <h2>Семья</h2>
      {!relatives.length && <p>Родственники пока не указаны.</p>}
      {relatives.map(([label, relative]) => (
        <Link key={label + relative.id} href={`/people/${relative.id}`} scroll={false}
          onNavigate={() => {
            setPane("tree");
            setMode(view);
            setDetailId(relative.id);
          }}>
          <span>{label}</span>
          <strong>{formatFio(relative) || relative.firstName}</strong>
          <span aria-hidden="true">›</span>
        </Link>
      ))}
    </section>
  );
  const ask = (
    <button className="person-ask" type="button" onClick={() => {
      setPane("tree");
      setKinA(self ?? family.person);
      setKinB(self && self.id !== personId ? family.person : null);
      setKinOpen(true);
    }}>
      {self && self.id !== personId ? "Кем мне приходится?" : "Узнать родство"}
    </button>
  );
  const moreRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  function closeProfile() {
    setPane("tree");
    requestAnimationFrame(() => moreRef.current?.focus({ preventScroll: true }));
  }
  useEffect(() => {
    if (pane === "card") backRef.current?.focus();
  }, [pane]);

  const panel = (
    <section className="echo-panel person-profile" aria-label="Полный профиль"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !editing && !role) closeProfile();
      }}>
      <button ref={backRef} type="button" className="person-back" onClick={closeProfile}>← К древу</button>
      <div className="person-columns">
      <div>
      <div className="echo-who">
        {inCensus ? (
          <Link href="/census" className="echo-stamp-link">
            <CensusStamp label="Перепись" />
          </Link>
        ) : (
          <p className="echo-kicker">Выбран</p>
        )}
        <h1>{formatFio(family.person) || family.person.firstName}</h1>
        {me.isMe ? (
          <p className="echo-me">
            <span className="echo-me-badge">Это вы</span>
            <button
              type="button"
              className="echo-me-undo"
              disabled={claimBusy}
              onClick={() => void setItsMe(false)}
            >
              Это не я
            </button>
          </p>
        ) : me.canClaim ? (
          <button
            type="button"
            className="echo-claim"
            disabled={claimBusy}
            onClick={() => void setItsMe(true)}
          >
            Это я
          </button>
        ) : null}
        <p>
          {[years, family.person.gender === "male" ? "мужчина" : "женщина", clanHint]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {family.person.description ? (
          <div className="echo-about">
            <p className="echo-about-title">
              {family.person.gender === "male" ? "Каким он был" : "Какой она была"}
            </p>
            {family.person.description.split(/\n{2,}/).map((part, index) => (
              <p key={index}>{part}</p>
            ))}
          </div>
        ) : canEdit ? (
          <button type="button" className="echo-about-add" onClick={() => setEditing(true)}>
            + Рассказать, {family.person.gender === "male" ? "каким он был" : "какой она была"}
          </button>
        ) : null}
        {family.person.aliases.length > 0 ? (
          <p>Также: {family.person.aliases.join(", ")}</p>
        ) : null}
        {family.person.sourceNote ? <p>Источник: {family.person.sourceNote}</p> : null}
      </div>

      {inCensus ? (
        livingDown > 0 ? (
          <div className="echo-line is-linked">
            <p className="echo-line-title">Линия до наших дней</p>
            <p>
              Потомки внесены в древо — от переписи до сегодняшнего дня.
            </p>
          </div>
        ) : (
          <div className="echo-line is-open">
            <p className="echo-line-title">Линия до наших дней</p>
            <p>
              Пока не доведена до наших дней. Знаете детей или внуков? Добавьте их, и
              линия соединится с сегодняшним днём.
            </p>
            {canEdit ? (
              <button
                type="button"
                className="echo-line-action"
                onClick={() => {
                  setSibling(false);
                  setRole("child");
                }}
              >
                Добавить ребёнка
              </button>
            ) : null}
          </div>
        )
      ) : pathUp ? (
        <div className="echo-line is-linked">
          <p className="echo-line-title">Линия дошла до переписи 1886</p>
          <ol className="echo-path">
            {pathUp.map((step) => (
              <li key={step.person.id}>
                {step.up === 0 ? (
                  <span>{step.person.firstName}</span>
                ) : (
                  <Link href={`/people/${step.person.id}`}>{step.person.firstName}</Link>
                )}
                <span>
                  {generationWord(step.up, step.person.gender)}
                  {step.person.inCensus1886 ? " · 1886" : ""}
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="echo-line is-open">
          <p className="echo-line-title">До переписи 1886</p>
          <p>
            Линия пока не дошла до переписи. Добавьте отца, деда, прадеда — кого
            помните. Когда цепочка дойдёт до человека из переписи, она соединится.
          </p>
          {!canEdit ? null : !family.father ? (
            <button type="button" className="echo-line-action" onClick={() => setRole("father")}>
              Добавить отца
            </button>
          ) : !family.mother ? (
            <button type="button" className="echo-line-action" onClick={() => setRole("mother")}>
              Добавить мать
            </button>
          ) : (
            <Link href={`/people/${family.father.id}`} className="echo-line-action">
              Продолжить у отца
            </Link>
          )}
        </div>
      )}

      {family.clan.mismatch && family.clan.claimed && family.clan.computed ? (
        <p className="echo-warn">
          Заявленный род «{family.clan.claimed.name}» не совпадает с вычисленным
          «{family.clan.computed.name}».
        </p>
      ) : null}

      {error ? <p className="echo-warn">{error}</p> : null}

      {pendingRequest ? (
        <p className="echo-warn">
          Ждёт подтверждения хранителя:{" "}
          {pendingRequest.kind === "person.merge" ? "слияние с другой карточкой" : "удаление"}.
          Заявку подал(а) {pendingRequest.requestedByName}
          {pendingRequest.reason ? ` — «${pendingRequest.reason}»` : ""}.
        </p>
      ) : null}

      </div>
      <div>
      {ask}
      {familyList}
      {(canEdit || keeper) && (
      <details className="person-manage">
      <summary>Управление карточкой</summary>
      {canEdit ? (
      <div className="echo-actions">
        <button type="button" onClick={() => setRole("spouse")}>
          {family.person.gender === "male" ? "Добавить супругу" : "Добавить супруга"}
        </button>
        <button
          type="button"
          disabled={!siblingParent}
          title={siblingParent ? undefined : "Сначала укажите отца или мать"}
          onClick={() => {
            if (!siblingParent) return;
            setSibling(true);
            setRole("child");
          }}
        >
          Добавить брата или сестру
        </button>
        <button
          type="button"
          onClick={() => {
            setSibling(false);
            setRole("child");
          }}
        >
          Добавить ребёнка
        </button>
        {family.father ? null : (
          <button type="button" onClick={() => setRole("father")}>
            Добавить отца
          </button>
        )}
        {family.mother ? null : (
          <button type="button" onClick={() => setRole("mother")}>
            Добавить мать
          </button>
        )}
        <button type="button" className="is-quiet" onClick={() => setEditing(true)}>
          Изменить карточку
        </button>
      </div>
      ) : (
        <p className="echo-note">У вас доступ только для просмотра.</p>
      )}

      {keeper && <div className="echo-links">
        {family.father ? (
          <RelationRow
            person={family.father}
            action="Отвязать отца"
            busy={busyId === family.father.id}
            onUnlink={keeper ? () => unlink("father", family.father!) : undefined}
          />
        ) : null}
        {family.mother ? (
          <RelationRow
            person={family.mother}
            action="Отвязать мать"
            busy={busyId === family.mother.id}
            onUnlink={keeper ? () => unlink("mother", family.mother!) : undefined}
          />
        ) : null}
        {family.spouses.map((spouse) => (
          <RelationRow
            key={spouse.id}
            person={spouse}
            action="Отвязать супруга"
            busy={busyId === spouse.id}
            onUnlink={keeper ? () => unlink("spouse", spouse) : undefined}
          />
        ))}
        {family.children.map((child) => (
          <RelationRow
            key={child.id}
            person={child}
            action="Отвязать ребёнка"
            busy={busyId === child.id}
            onUnlink={keeper ? () => unlink("child", child) : undefined}
          />
        ))}
      </div>}
      <div className="echo-more">
        {keeper ? <Link href={`/admin/log?person=${personId}`}>История изменений</Link> : null}
        {keeper ? <Link href="/duplicates">Вероятные дубли</Link> : null}
      </div>
      </details>
      )}
      </div>
      </div>
    </section>
  );

  return (
    <div className="echo-page">
      <section className="echo-stage" inert={pane === "card"}>
        <div className="echo-toolbar">
          <div className="echo-mode echo-mode-4" role="tablist" aria-label="Вид древа">
            {TREE_VIEWS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={view === item.value}
                className={view === item.value ? "is-on" : ""}
                onClick={() => changeView(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`echo-kin-toggle ${kinOpen ? "is-on" : ""}`}
            aria-pressed={kinOpen}
            onClick={() => (kinOpen ? setKinOpen(false) : openKinship())}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="6" cy="6" r="2.5" />
              <circle cx="18" cy="18" r="2.5" />
              <path d="M6 8.5V13a3 3 0 0 0 3 3h6.5" />
            </svg>
            Родство
          </button>
        </div>

        <div className="tree-controls">
          <div className="tree-history">
            <button type="button" disabled={!previous} aria-label="Назад по древу" onClick={() => go(previous)}>←</button>
            <button type="button" disabled={!next} aria-label="Вперёд по древу" onClick={() => go(next)}>→</button>
            {myId && myId !== personId && indexed.byId.has(myId) ? (
              <button type="button" onClick={() => go(myId)}>К себе</button>
            ) : null}
          </div>
          {view === "village" ? <span>Все поколения · {viewPeople.length} чел.</span> : (
            <label>Поколения
              <select value={depth} onChange={event => {
                const value = DEPTHS.find(d => String(d) === event.target.value);
                if (value) setDepth(value);
              }}>
                {options.map(({ depth: d, people }) => <option key={d} value={d}>{d === "all" ? "Все" : "↑ " + d + "  ↓ " + d} · {people.length} чел.</option>)}
              </select>
            </label>
          )}
        </div>
        {viewPeople.length > filtered.length ? <p className="echo-caption">Дополнительно показан путь родства.</p> : null}
        {view === "tukhum" && tukhumRoot ? (
          <p className="echo-caption">
            {tukhum.people.length > 1
              ? `Род от ${formatFio(tukhumRoot) || tukhumRoot.firstName} по мужской линии. Дочери показаны, их дети — уже в роду мужа.`
              : "Отцовская линия пока не внесена — добавьте отца, деда, прадеда."}
          </p>
        ) : null}

        {kinOpen ? (
          <KinshipBar
            focus={family.person}
            first={kinA}
            second={kinB}
            onFirst={setKinA}
            onSecond={setKinB}
            loading={Boolean(pairKey) && !kinReady}
            error={kinReady ? kinData.error : ""}
            lines={kinLines}
            lineIndex={lineIndex}
            myId={myId}
            onLine={index => setLineChoice({ key: pairKey, index })}
            offMap={false}
            onClose={() => setKinOpen(false)}
          />
        ) : null}

        {censusAncestor ? (
          <p className="echo-plaque">
            Линия дошла до переписи 1886 года: {censusAncestor.person.firstName},{" "}
            {generationWord(censusAncestor.up, censusAncestor.person.gender)}.
          </p>
        ) : null}

        <div className="echo-canvas">
          <TreeMap
            navigation={navigation}
            fitRef={fitRef}
            onNavigate={(id, offset) => {
              setMode(view);
              if (window.matchMedia("(max-width: 899px)").matches) setDetailId(id);
              if (id !== personId) go(id, offset);
            }}
            people={viewPeople}
            graph={indexed}
            focusId={personId}
            myId={myId}
            path={kinOpen ? kinRoute : null}
            picking={kinOpen}
            marks={kinOpen ? [kinA?.id, kinB?.id].filter((id): id is string => Boolean(id)) : []}
            onPick={pickForKinship}
            onAskKinship={(person) => openKinship(person)}
          />
        </div>
        {!kinOpen && detailId !== personId && (
          <div className="mobile-tree tree-dock">
              <div className="dock-controls" key="depth">
                <button type="button" aria-label="Меньше поколений"
                  disabled={view !== "village" && !steps.previous}
                  onClick={() => {
                    if (view === "village") chooseDepth(3);
                    else if (steps.previous) chooseDepth(steps.previous.depth);
                  }}>−</button>
                <button type="button" aria-haspopup="dialog" onClick={() => settings.current?.showModal()}>
                  <span aria-live="polite">
                    {view === "village" ? "Всё село" : depth === "all" ? "Все поколения" :
                      depth + (depth === 5 ? " поколений" : " поколения")} ⌄
                    <small>{!canExpand && view !== "village" ? limitHint + " · " : ""}{filtered.length} чел.</small>
                  </span>
                </button>
                <button type="button" aria-label="Больше поколений" disabled={!canExpand}
                  onClick={() => { if (steps.next) chooseDepth(steps.next.depth); }}>+</button>
                <button type="button" aria-label="Вписать древо в экран" onClick={() => fitRef.current?.()}>
                  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>
                  </svg>
                </button>
              </div>
            <dialog ref={settings} className="tree-settings" aria-label="Что показать">
              <form method="dialog">
                <h2>Что показать</h2>
                <p>Поколения считаются вверх и вниз от выбранного человека.</p>
                {(view === "close" || view === "village") && (
                  <p>С 4 поколений добавляются боковые ветви. Для них считаем шаги между людьми, включая браки.</p>
                )}
                {options.map(({ depth: d, people }) => (
                  <button key={d} aria-pressed={view !== "village" && depth === d}
                    onClick={() => chooseDepth(d)}>
                    {d === "all" ? "Все поколения" : d + (d === 5 ? " поколений" : " поколения")} · {people.length} чел.
                  </button>
                ))}
                <button aria-pressed={view === "village"} onClick={() => changeView("village")}>Всё село · {graph.people.length} чел.</button>
                <details>
                  <summary>Ветви и переходы</summary>
                  {TREE_VIEWS.filter(item => item.value !== "village").map(item => (
                    <button key={item.value} aria-pressed={view === item.value} onClick={() => changeView(item.value)}>{item.label}</button>
                  ))}
                  {previous && <button onClick={() => go(previous)}>Назад по древу</button>}
                  {next && <button onClick={() => go(next)}>Вперёд по древу</button>}
                  {myId && myId !== personId && <button onClick={() => go(myId)}>К себе</button>}
                </details>
                <button>Закрыть</button>
              </form>
            </dialog>
          </div>
        )}
      </section>

      <aside key={personId} aria-label="Карточка человека" inert={pane === "card"}
        className={`person-preview ${detailId !== personId || kinOpen ? "is-hidden-mobile" : ""}`}>
        <button type="button" className="mobile-tree person-close" aria-label="Закрыть карточку"
          onClick={() => setDetailId(null)}>×</button>
        <h2>{fullName}</h2>
        <p>{[myId === personId && "Это вы", years, clanHint].filter(Boolean).join(" · ")}</p>
        <div className="person-buttons">
          {ask}
          <button ref={moreRef} type="button" onClick={() => setPane("card")}>Подробнее</button>
        </div>
        {familyList}
      </aside>
      {pane === "card" && panel}

      {role ? (
        <AddRelativeSheet
          key={`${role}-${sheetRound}`}
          personId={sibling && siblingParent ? siblingParent.id : personId}
          role={role}
          family={sibling && siblingParent ? siblingFamily : family}
          onClose={() => {
            setRole(null);
            setSibling(false);
          }}
          onSaved={() => {
            setRole(null);
            setSibling(false);
            setPane("tree");
          }}
          onAgain={(next) => {
            setRole(next);
            setSheetRound((round) => round + 1);
          }}
        />
      ) : null}

      {editing ? (
        <EditPersonSheet
          person={family.person}
          foundedClans={family.foundedClans}
          deleteMode={owner ? "now" : canEdit ? "request" : null}
          hasPendingDelete={Boolean(pendingRequest)}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </div>
  );
}
