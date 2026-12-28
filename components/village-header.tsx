"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import styles from "@/app/village.module.css";

export function VillageHeader() {
  const home = usePathname() === "/";
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  return (
    <header className={styles.header}
      onKeyDown={event => {
        if (open && event.key === "Escape") {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <VillageBrand onClick={() => setOpen(false)} />
      <Link href="/login" className={styles.login} onClick={() => setOpen(false)}>Войти</Link>
      <button type="button" ref={toggle} className={styles.toggle}
        aria-controls="village-links" aria-expanded={open} aria-label="Меню"
        onClick={() => setOpen(!open)}>
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d={open ? "M4 4l16 16M4 20L20 4" : "M2 5h20M2 12h20M2 19h20"}/>
        </svg>
      </button>
      <nav id="village-links" aria-label="О Камаше" className={styles.links} data-open={open}>
        <Link href="/" aria-current={home ? "page" : undefined} onClick={() => setOpen(false)}>Главная</Link>
        <Link href="/#history" onClick={() => setOpen(false)}>История села</Link>
        <Link href="/#about" onClick={() => setOpen(false)}>О проекте</Link>
      </nav>
    </header>
  );
}

export function VillageBrand({ name = "Камаша", onClick }: { name?: string; onClick?: () => void }) {
  return (
      <Link href="/" className={styles.brand} onClick={onClick}>
        <svg viewBox="0 0 56 48" width="56" height="48" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="3">
          <path d="M28 4l7 7-7 7-7-7zM28 30l7 7-7 7-7-7zM9 17l-5 5 9 9 21-21M47 17l5 5-9 9-21-21M12 12l6 6-5 5M44 12l-6 6 5 5M18 34l10-10 10 10"/>
        </svg>
        {name}
      </Link>
  );
}
