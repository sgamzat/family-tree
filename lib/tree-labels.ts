/** Масштаб применяется ко всему древу, включая текст внутри карточек. */
export function labelMode(k: number) {
  if (k >= 0.85) return "details";
  if (k >= 0.5) return "wrapped";
  if (k >= 0.34) return "short";
  if (k >= 0.2) return "initials";
  return "overview";
}

export function nameInitials(name: string) {
  return name.trim().split(/[\s‐‑-]+/u).filter(Boolean).slice(0, 2)
    .map(part => Array.from(part)[0]).join("").toLocaleUpperCase("ru");
}
