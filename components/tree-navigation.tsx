"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Depth, TreeView } from "@/lib/tree-views";

function useNavigationState() {
  const router = useRouter();
  const pathname = usePathname();
  const id = pathname.split("/")[2];
  const [depth, setDepth] = useState<Depth>(3);
  const [mode, setMode] = useState<TreeView>("close");
  const [detailId, setDetailId] = useState<string | null>(null);
  const zoom = useRef<number | null>(null);
  const origin = useRef<{ id: string; x: number; y: number } | null>(null);
  const getZoom = useCallback(() => zoom.current, []);
  const saveZoom = useCallback((value: number) => { zoom.current = value; }, []);
  const takeOrigin = useCallback((target: string) => {
    if (origin.current?.id !== target) return null;
    const point = origin.current;
    origin.current = null;
    return point;
  }, []);
  const [trail, setTrail] = useState({ ids: [id], cursor: 0 });
  const { ids, cursor } = trail;
  // Соседние посещения учитывают и переходы кнопками браузера.
  if (id !== ids[cursor]) {
    if (detailId !== id) setDetailId(null);
    if (id === "new" || ids[cursor] === "new") setTrail({ ids: [id], cursor: 0 });
    else if (ids[cursor-1] === id) setTrail({ ids, cursor: cursor-1 });
    else if (ids[cursor+1] === id) setTrail({ ids, cursor: cursor+1 });
    else setTrail({ ids: [...ids.slice(0, cursor+1), id], cursor: cursor+1 });
  }
  function go(target: string, offset?: { x: number; y: number }) {
    origin.current = offset ? { id: target, ...offset } : null;
    router.push("/people/" + encodeURIComponent(target), { scroll: false });
  }
  return { detailId, setDetailId, depth, setDepth, mode, setMode, getZoom, saveZoom, takeOrigin, go,
    previous: ids[cursor-1], next: ids[cursor+1] };
}

const Navigation = createContext<ReturnType<typeof useNavigationState> | null>(null);
export function TreeNavigation({ children }: { children: React.ReactNode }) {
  const state = useNavigationState();
  return <Navigation.Provider value={state}>{children}</Navigation.Provider>;
}
export function useTreeNavigation() {
  const state = useContext(Navigation);
  if (!state) throw new Error("Нет навигации древа");
  return state;
}
