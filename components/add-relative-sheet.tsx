"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { PersonPicker } from "@/components/person-picker";
import { PersonExtras } from "@/components/person-extras";
import { PersonFields, emptyPersonForm, formToInput, splitDate } from "@/components/person-fields";
import { Sheet } from "@/components/sheet";
import { MatchPanel } from "@/components/match-panel";
import { useMarriageChoice } from "@/components/marriage-choice";
import { api } from "@/lib/api";
import {
  formatFio,
  genitive,
  parsePersonInput,
  patronymicFromName,
  relativeYearWarning,
  suggestRelativeNames,
  type FamilyDTO,
  type Gender,
  type PersonDTO,
  type RelationRole,
} from "@/lib/names";
import { usePersonSearch } from "@/lib/use-person-search";

type Props = {
  personId: string;
  role: RelationRole;
  family: FamilyDTO;
  onClose: () => void;
  onSaved: () => void;
  /** «Продолжить»: добавить ещё одного родственника тому же человеку. */
  onAgain?: (role: RelationRole, parent?: PersonDTO | null) => void;
  initialGender?: Gender;
  initialParent?: PersonDTO | null;
  siblingOf?: PersonDTO;
};

function defaultGender(role: RelationRole, personGender: Gender): Gender {
  if (role === "father") return "male";
  if (role === "mother") return "female";
  if (role === "spouse") return personGender === "male" ? "female" : "male";
  return "male";
}

/** «Отец Гасан-Гусейна», «Жена Гамзата», «Ребёнок Розы». */
function sheetTitle(role: RelationRole, person: PersonDTO): string {
  const whose = genitive(person.firstName, person.gender);
  const noun =
    role === "father"
      ? "Отец"
      : role === "mother"
        ? "Мать"
        : role === "spouse"
          ? person.gender === "male"
            ? "Жена"
            : "Муж"
          : "Ребёнок";
  return `${noun} ${whose}`;
}

function relationWord(role: RelationRole, saved: PersonDTO, anchor: PersonDTO): string {
  const whose = genitive(anchor.firstName, anchor.gender);
  if (role === "father") return `отец ${whose}`;
  if (role === "mother") return `мать ${whose}`;
  if (role === "spouse") return `${saved.gender === "male" ? "муж" : "жена"} ${whose}`;
  return `${saved.gender === "male" ? "сын" : "дочь"} ${whose}`;
}

/** Кто появился после сохранения: новый человек или выбранный из древа. */
function findSaved(role: RelationRole, before: FamilyDTO, after: FamilyDTO, pickedId?: string) {
  const all = [after.father, after.mother, ...after.spouses, ...after.children].filter(
    (person): person is PersonDTO => Boolean(person),
  );
  if (pickedId) return all.find((person) => person.id === pickedId) ?? null;
  if (role === "father") return after.father;
  if (role === "mother") return after.mother;
  const known = new Set((role === "spouse" ? before.spouses : before.children).map((p) => p.id));
  return (role === "spouse" ? after.spouses : after.children).find((p) => !known.has(p.id)) ?? null;
}

type Next = { label: string; href?: string; again?: RelationRole };

function nextSteps(role: RelationRole, saved: PersonDTO, family: FamilyDTO): Next[] {
  const of = genitive(saved.firstName, saved.gender);
  const anchor = family.person;
  const steps: Next[] = [];
  if (role === "father" || role === "mother") {
    steps.push({ label: `Отец ${of}`, href: `/people/${saved.id}?add=father` });
    steps.push({ label: `Мать ${of}`, href: `/people/${saved.id}?add=mother` });
    if (role === "father" && !family.mother) steps.push({ label: `Мать ${genitive(anchor.firstName, anchor.gender)}`, again: "mother" });
    if (role === "mother" && !family.father) steps.push({ label: `Отец ${genitive(anchor.firstName, anchor.gender)}`, again: "father" });
  } else if (role === "child") {
    steps.push({ label: `Добавить ещё одного ребёнка`, again: "child" });
    steps.push({ label: `${saved.gender === "male" ? "Жена" : "Муж"} ${of}`, href: `/people/${saved.id}?add=spouse` });
    steps.push({ label: `Дети ${of}`, href: `/people/${saved.id}?add=child` });
  } else {
    steps.push({ label: `Ребёнок ${genitive(anchor.firstName, anchor.gender)}`, again: "child" });
    steps.push({ label: `Отец ${of}`, href: `/people/${saved.id}?add=father` });
  }
  return steps;
}

export function AddRelativeSheet({ personId, role, family, onClose, onSaved, onAgain,
  initialGender: chosenGender, initialParent, siblingOf }: Props) {
  const router = useRouter();
  const genderLocked = !!chosenGender || role === "father" || role === "mother";
  const initialGender = chosenGender ?? defaultGender(role, family.person.gender);
  const [existing, setExisting] = useState(false);
  const [picked, setPicked] = useState<PersonDTO | null>(null);
  const [second, setSecond] = useState<PersonDTO | null>(initialParent ?? null);
  const [parentMode, setParentMode] = useState(initialParent ? "selected" : "none");
  const [parentName, setParentName] = useState("");
  const [confirmedName, setConfirmedName] = useState("");
  const parentGender = family.person.gender === "male" ? "female" : "male";
  const parentLabel = parentGender === "female" ? "Мать" : "Отец";
  const [saved, setSaved] = useState<PersonDTO | null>(null);
  const marriage = useMarriageChoice(saved ? "" : personId, role, existing ? picked?.id : undefined,
    second?.id, parentMode === "new" && !!parentName.trim());
  const parentSearch = usePersonSearch({
    firstName: parentName, gender: parentGender, match: true, enabled: parentMode === "new",
  });
  const parentPending = parentMode === "new" && (!parentName.trim() || parentSearch.loading ||
    (parentSearch.hits.length > 0 && confirmedName !== parentName));
  function suggestions(gender: Gender, parent = second, mode = parentMode, name = parentName) {
    const values = suggestRelativeNames(role, family.person, { childGender: gender, spouse: parent });
    if (mode === "new" && parentGender === "male" && name.trim()) {
      values.patronymic = patronymicFromName(name.trim(), gender);
      values.hint = "Проверьте фамилию и отчество ребёнка.";
    }
    return values;
  }
  const suggested = suggestions(initialGender);
  const [form, setForm] = useState(() => ({
    ...emptyPersonForm(initialGender),
    lastName: suggested.lastName,
    firstName: suggested.firstName,
    patronymic: suggested.patronymic,
  }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const hint = suggestions(form.gender).hint;

  function selectParent(mode: string, parent: PersonDTO | null, name = parentName) {
    const next = suggestions(form.gender, parent, mode, name);
    const prev = suggestions(form.gender);
    setParentName(name);
    setForm({ ...form,
      lastName: form.lastName === prev.lastName ? next.lastName : form.lastName,
      patronymic: form.patronymic === prev.patronymic ? next.patronymic : form.patronymic,
    });
    setSecond(parent);
    setParentMode(mode);
    setError("");
  }

  function changeForm(next: typeof form) {
    if (role === "child" && next.gender !== form.gender) {
      const previous = suggestions(form.gender);
      const updated = suggestions(next.gender);
      setForm({
        ...next,
        lastName: form.lastName === previous.lastName ? updated.lastName : next.lastName,
        patronymic: form.patronymic === previous.patronymic ? updated.patronymic : next.patronymic,
      });
      return;
    }
    setForm(next);
  }

  const excludeIds = useMemo(() => {
    const ids = [
      family.person.id,
      family.father?.id,
      family.mother?.id,
      ...family.spouses.map((person) => person.id),
      ...family.children.map((person) => person.id),
      ...family.siblings.map((person) => person.id),
    ];
    return ids.filter((id): id is string => Boolean(id));
  }, [family]);

  const { hits, loading, error: matchError } = usePersonSearch({
    enabled: !existing,
    lastName: form.lastName,
    firstName: form.firstName,
    patronymic: form.patronymic,
    gender: form.gender,
    excludeIds,
    nearId: personId,
    role,
    match: true,
  });
  const nameKey = [form.lastName, form.firstName, form.patronymic, form.gender].join("|");
  const [dismissKey, setDismissKey] = useState("");
  const [attentionKey, setAttentionKey] = useState("");
  const dismissed = dismissKey === nameKey;
  const unanswered = hits.length > 0 && !dismissed;

  const warning = relativeYearWarning(
    role,
    family.person,
    splitDate(form.born).year,
    splitDate(form.died).year,
    form.gender,
  );

  async function send(body: Record<string, unknown>) {
    if (parentPending || (parentMode === "search" && !second)) {
      setError("Выберите второго родителя или оставьте поле пустым через «Пока не указывать».");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const after = await api<FamilyDTO & { linkedId: string; selectedParent: PersonDTO | null }>("/api/relations", {
        method: "POST",
        body: JSON.stringify({
          personId, role, ...body, ...marriage.fields, siblingOfId: siblingOf?.id, secondParentId: second?.id,
          newParent: parentMode === "new" ? { gender: parentGender, firstName: parentName.trim() } : undefined,
          sourceNote: form.sourceNote,
        }),
      });
      router.refresh();
      setSecond(after.selectedParent);
      const person = findSaved(role, family, after, after.linkedId);
      if (person) setSaved(person);
      else onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить");
    } finally {
      setSaving(false);
    }
  }

  function create() {
    if (existing) {
      if (picked) void send({ existingPersonId: picked.id });
      return;
    }
    if (unanswered) {
      setAttentionKey(nameKey);
      setError("");
      return;
    }
    let newPerson;
    try {
      newPerson = parsePersonInput(formToInput(form));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Проверьте поля");
      return;
    }
    void send({ newPerson, namesakeOf: hits.map((hit) => hit.id) });
  }

  if (saved) {
    return (
      <Sheet title="Добавлено" onClose={onSaved}>
        <div className="added">
          <p className="added-title">
            {saved.firstName} — {relationWord(role, saved, family.person)}
          </p>
          <p className="added-lead">
            {role === "father" || role === "mother"
              ? "Линия стала на поколение длиннее. Продолжим?"
              : "Продолжим?"}
          </p>
          <ul className="added-next">
            {nextSteps(role, saved, family).filter(step => !step.again || (onAgain && !siblingOf)).map((step) => (
              <li key={step.label}>
                {step.href ? (
                  <Link href={step.href} className="added-step" onClick={onSaved}>
                    <span>{step.label}</span>
                    <span aria-hidden="true">+</span>
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="added-step"
                    onClick={() => (onAgain && step.again ? onAgain(step.again, role === "child" ? second : null) : onSaved())}
                  >
                    <span>{step.label}</span>
                    <span aria-hidden="true">+</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="added-actions">
            <button type="button" className="btn-primary" onClick={onSaved}>
              Готово
            </button>
            <Link href={`/people/${saved.id}`} className="home-line-more" onClick={onSaved}>
              Открыть карточку {genitive(saved.firstName, saved.gender)}
            </Link>
          </div>
        </div>
      </Sheet>
    );
  }

  const title = siblingOf
    ? `${initialGender === "female" ? "Сестра" : "Брат"} · ${formatFio(siblingOf)}`
    : chosenGender && role === "child"
      ? `${chosenGender === "male" ? "Сын" : "Дочь"} · ${formatFio(family.person)}`
      : sheetTitle(role, family.person);
  const spouses = family.spouses.filter(p => p.gender === parentGender);
  const otherWarning = second && role === "child"
    ? relativeYearWarning(role, second, splitDate(form.born).year, splitDate(form.died).year, form.gender)
    : "";
  const wrongGender = existing && picked && genderLocked && picked.gender !== initialGender;
  const parentSummary = [formatFio(family.person), second ? formatFio(second) :
    parentMode === "new" ? parentName.trim() : ""].filter(Boolean).join(" и ");
  return (
    <Sheet title={title} onClose={onClose}>
      <fieldset className="relative-form" disabled={saving}>
      <div className="relative-options is-grid">
        <button aria-pressed={!existing} onClick={() => { setExisting(false); setError(""); }}>Новый человек</button>
        <button aria-pressed={existing} onClick={() => { setExisting(true); setError(""); }}>Найти в древе</button>
      </div>
      {role === "child" && (
        <div className="relative-parents">
          {siblingOf ? <strong>Общие родители · {parentSummary}</strong> : <>
            <span>{family.person.gender === "male" ? "Отец" : "Мать"} · {formatFio(family.person)}</span>
            <label className="person-field">
              <span>{parentLabel}</span>
              <select className="field" value={parentMode === "selected" ? second?.id : parentMode}
                onChange={event => {
                  const value = event.target.value;
                  const selected = spouses.find(p => p.id === value);
                  selectParent(selected ? "selected" : value, selected ?? null);
                }}>
                <option value="none">Пока не указывать</option>
                {spouses.map(p => <option key={p.id} value={p.id}>{formatFio(p)} {p.birthYear ?? ""}</option>)}
                {second && !spouses.some(p => p.id === second.id) &&
                  <option value={second.id}>{formatFio(second)}</option>}
                <option value="search">Выбрать из древа</option>
                <option value="new">Создать новую карточку</option>
              </select>
            </label>
            {parentMode === "search" && <PersonPicker label={parentLabel} value={null} excludeId={personId}
              onChange={p => {
                if (p?.gender !== parentGender) return setError("Проверьте пол выбранного родителя");
                selectParent("selected", p);
              }} />}
            {parentMode === "new" && <>
              <label className="person-field">
                <span>{parentGender === "male" ? "Имя отца" : "Имя матери"}</span>
                <input className="field" value={parentName} onChange={event => selectParent("new", null, event.target.value)} />
              </label>
              <MatchPanel hits={parentSearch.hits} loading={parentSearch.loading} gender={parentGender}
                saving={saving} dismissed={confirmedName === parentName} onPick={p => selectParent("selected", p)}
                onDismiss={() => setConfirmedName(parentName)} onUndo={() => setConfirmedName("")} />
              {parentSearch.error && <p>Не удалось проверить совпадения для родителя.</p>}
            </>}
          </>}
        </div>
      )}
      {existing ? <>
        <PersonPicker label="Выберите человека" value={picked} excludeId={personId} onChange={p => {
          setPicked(p);
          setError("");
        }} />
        {wrongGender && <p className="person-form-warning">Пол не соответствует выбранной роли.</p>}
        <label className="person-field mt-3">
          <span>Источник сведений о родстве (необязательно)</span>
          <input className="field" value={form.sourceNote} onChange={e => setForm({...form, sourceNote: e.target.value})} />
        </label>
      </> : <>
      {marriage.alreadyMarried ? <div className="mb-2">{marriage.control}</div> : <p className="person-form-hint mb-2">
        {role === "child" ? "Фамилию и отчество можно изменить." : hint || "Фамилию и даты можно указать позже."}
      </p>}
      <PersonFields
        value={form}
        onChange={changeForm}
        lockGender={genderLocked}
        dateWarning={[warning, otherWarning].filter(Boolean).join(" ")}
        afterName={
          <MatchPanel
            hits={hits}
            loading={loading}
            gender={form.gender}
            saving={saving}
            dismissed={dismissed}
            attention={attentionKey === nameKey && unanswered}
            onPick={hit => { setPicked(hit); setExisting(true); setError(""); }}
            onDismiss={() => setDismissKey(nameKey)}
            onUndo={() => setDismissKey("")}
          />
        }
        extras={<PersonExtras value={form} onChange={setForm} />}
      />
      {matchError && <p className="person-form-warning">Не удалось проверить совпадения.</p>}
      </>}
      {(existing || !marriage.alreadyMarried) && marriage.control}
      <div className="person-form-submit">
        {role === "child" && !siblingOf && !marriage.alreadyMarried && (second || parentMode === "new") &&
          <p className="person-form-hint">Родители · {parentSummary}</p>}
        {!existing && attentionKey === nameKey && unanswered ? (
          <p className="person-form-warning">
            Сначала ответьте выше: это {form.gender === "male" ? "он" : "она"} или другой человек.
          </p>
        ) : null}
        {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}
        <button type="button" className="btn-primary" disabled={saving || marriage.pending || parentPending || (existing ? !picked || !!wrongGender : loading)} onClick={create}>
          {saving
            ? "Сохраняем…"
            : existing ? "Связать с выбранным человеком"
            : role === "father"
              ? "Добавить отца"
              : role === "mother"
                ? "Добавить мать"
                : role === "spouse"
                  ? family.person.gender === "male"
                    ? "Добавить жену"
                    : "Добавить мужа"
                  : siblingOf ? (form.gender === "male" ? "Добавить брата" : "Добавить сестру")
                  : form.gender === "male" ? "Добавить сына" : "Добавить дочь"}
        </button>
      </div>
      </fieldset>
    </Sheet>
  );
}
