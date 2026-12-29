"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";

export function MarriageActions({a,b,skipped}: {a:string; b:string; skipped:boolean}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  function decide(decision: "confirm" | "skip") {
    setError("");
    start(async () => {
      try {
        await api("/api/admin/marriages", {method:"POST",body:JSON.stringify({a,b,decision})});
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Не удалось сохранить решение");
      }
    });
  }
  return (
    <div className="admin-actions">
      <button className="btn-primary" disabled={busy} onClick={() => decide("confirm")}>Подтвердить брак</button>
      {!skipped && <button className="btn-secondary" disabled={busy} onClick={() => decide("skip")}>Оставить без изменений</button>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
