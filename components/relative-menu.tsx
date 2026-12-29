"use client";

import { useState } from "react";
import { Sheet } from "@/components/sheet";
import { formatFio, type FamilyDTO, type Gender, type RelationRole } from "@/lib/names";

export type RelativeChoice = {
  role: RelationRole;
  gender?: Gender;
  shared?: "both" | "father" | "mother";
};

export function RelativeMenu({ family, onChoose, onClose }: {
  family: FamilyDTO;
  onChoose: (choice: RelativeChoice) => void;
  onClose: () => void;
}) {
  const [sibling, setSibling] = useState<Gender | null>(null);
  const { person, father, mother } = family;
  if (sibling) {
    const choose = (shared: RelativeChoice["shared"]) => onChoose({ role: "child", gender: sibling, shared });
    return (
      <Sheet title="Какие родители общие?" onClose={onClose}>
        <div className="relative-options">
          {father && mother && <button onClick={() => choose("both")}>Оба родителя · {father.firstName} и {mother.firstName}</button>}
          {father && <button onClick={() => choose("father")}>Только отец · {formatFio(father)}</button>}
          {mother && <button onClick={() => choose("mother")}>Только мать · {formatFio(mother)}</button>}
          <button onClick={() => setSibling(null)}>← Назад</button>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title="Кого добавить?" onClose={onClose}>
      <p className="mb-3">{formatFio(person)}</p>
      <div className="relative-options is-grid">
        {!father && <button onClick={() => onChoose({ role: "father" })}>Отца</button>}
        {!mother && <button onClick={() => onChoose({ role: "mother" })}>Мать</button>}
        <button disabled={!father && !mother} onClick={() => setSibling("male")}>Брата</button>
        <button disabled={!father && !mother} onClick={() => setSibling("female")}>Сестру</button>
        <button onClick={() => onChoose({ role: "child", gender: "male" })}>Сына</button>
        <button onClick={() => onChoose({ role: "child", gender: "female" })}>Дочь</button>
        <button onClick={() => onChoose({ role: "spouse" })}>{person.gender === "male" ? "Супругу" : "Супруга"}</button>
      </div>
      {!father && !mother && <p className="person-form-hint">Чтобы добавить брата или сестру, сначала укажите общего родителя.</p>}
    </Sheet>
  );
}
