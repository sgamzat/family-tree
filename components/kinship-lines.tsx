import type { KinshipPath } from "@/lib/kinship";

export function KinshipLines({ lines, index, onChange }: {
  lines: KinshipPath[];
  index: number;
  onChange: (index: number) => void;
}) {
  if (lines.length < 2) return null;
  return (
    <select aria-label="Выбрать линию родства" className="kin-next max-w-full min-w-0"
      value={index || ""} onChange={event => onChange(Number(event.target.value))}>
      <option value="" hidden disabled>Другие линии родства</option>
      {lines.map((path, i) => (
        <option key={i} value={i}>
          {i === 0 ? "Основная линия"
            : `Линия ${i + 1} · ${path.steps.slice(1,-1).map(s => s.person.firstName).join(" → ")}`}
        </option>
      ))}
    </select>
  );
}
