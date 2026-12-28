import Link from "next/link";
import { currentUser } from "@/lib/auth";
import styles from "./village.module.css";

export const metadata = {
  title: "Камаша — история семей",
  description: "История села Камаша и общее родословное древо жителей села и их потомков.",
};

export default async function HomePage() {
  const user = await currentUser();
  const tree = user?.personId ? `/people/${user.personId}` : "/family";
  return (
    <div className={styles.page}>
      <section className={styles.hero} aria-labelledby="village-title">
        <p className={styles.lak} lang="lbe">Кӏямаши</p>
        <h1 id="village-title">Камаша <em>История семей</em></h1>
        <div className={styles.mountains} aria-hidden="true" />
        <p className={styles.lead}>
          Здесь жители Камаша и их потомки собирают родословные своих семей и сохраняют память о предках.
        </p>
        <div className={styles.actions}>
          <Link className={styles.tree} href={user ? tree : "/login?next=%2Ffamily%3Fopen%3Dtree"}>
            {!user && (
              <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
                <rect x="4" y="10" width="16" height="12" rx="1"/>
                <path d="M7 10V7a5 5 0 0 1 10 0v3"/>
              </svg>
            )}
            Открыть древо
          </Link>
          <a className={styles.history} href="#history">История села <span aria-hidden="true">↗</span></a>
        </div>
      </section>
      <div className={styles.notes}>
        <section id="history">
          <h2>О селе</h2>
          <p>Камаша находится в Лакском районе Дагестана. Здесь мы собираем рассказы о селе и жизни его жителей.</p>
        </section>
        <section id="about">
          <h2>О проекте</h2>
          <p>В основе древа — перепись 1886 года, семейные документы и воспоминания жителей.</p>
        </section>
      </div>
    </div>
  );
}
