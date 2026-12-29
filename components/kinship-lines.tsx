import type { KinshipPath } from "@/lib/kinship";

export function KinshipLines({ lines, index, onChange }: {
  lines: KinshipPath[];
  index: number;
  onChange: (index: number) => void;
}) {
  if (lines.length < 2) return null;
  return (
    <label className="kin-next">
      <span aria-hidden="true">
        {index === 0 ? "Другие линии родства" : `Линия ${index + 1} из ${lines.length}`}
      </span>
      <span aria-hidden="true">⌄</span>
      <select aria-label="Выбрать линию родства"
        value={index} onChange={event => onChange(Number(event.target.value))}>
        {lines.map((path, i) => (
          <option key={i} value={i}>
            {i === 0 ? "Основная линия"
              : `Линия ${i + 1} · ${path.steps.slice(1, -1).map(s => s.person.firstName).join(" → ")}`}
          </option>
        ))}
      </select>
    </label>
  );
}
