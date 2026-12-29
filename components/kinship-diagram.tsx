import Link from "next/link";
import { formatFio, personYears } from "@/lib/names";
import { stepCaption, type KinshipPath } from "@/lib/kinship";
import { branchPoint } from "@/lib/kinship-view";

export function KinshipDiagram({ path, myId }: { path: KinshipPath; myId?: string | null }) {
  const { steps } = path;
  const apex = branchPoint(steps);
  const last = steps.length - 1;

  function card(i: number, caption?: string) {
    const { person } = steps[i];
    const years = personYears(person);
    const name = formatFio(person) || person.firstName;
    return (
      <Link href={`/people/${person.id}`} title={name}
        aria-label={[name, caption, years].filter(Boolean).join(", ")}
        className="kd-card" data-gender={person.gender} data-root={i === apex}
        data-end={i === 0 || i === last}>
        {caption && <small>{caption}</small>}
        <strong>{person.firstName}</strong>
        {years && <small>{years}</small>}
      </Link>
    );
  }

  if (apex === null) {
    return (
      <ol className="kd-chain" aria-label="Последовательность связей">
        {steps.map((step, i) => (
          <li key={step.person.id}>
            {i > 0 && <span>{stepCaption(step)}</span>}
            {card(i, step.person.id === myId ? "Вы" : undefined)}
          </li>
        ))}
      </ol>
    );
  }

  const root = steps[apex].person;
  const label = last === 2 ? (root.gender === "male" ? "Общий отец" : "Общая мать")
    : apex === 2 && last === 4 ? (root.gender === "male" ? "Общий дед" : "Общая бабушка")
    : "Общий предок";
  const levels = Math.max(apex, last - apex);
  return (
    <div className="kd-fork" role="group" aria-label="Две ветви от общего предка">
      <div className="kd-top">{card(apex, label)}</div>
      {Array.from({ length: levels }, (_, row) => (
        <div className="kd-row" key={row}>
          {[apex - row - 1, apex + row + 1].map((i, side) => {
            if (i < 0 || i > last) return <div key={side} />;
            const end = i === 0 || i === last;
            const caption = steps[i].person.id === myId ? "Вы" : undefined;
            return <div key={side} className={end ? "kd-end" : "kd-through"}>{card(i, caption)}</div>;
          })}
        </div>
      ))}
    </div>
  );
}
