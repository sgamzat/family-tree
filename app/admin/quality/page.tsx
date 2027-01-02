import Link from "next/link";
import { pageKeeper } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatFio } from "@/lib/names";
import { treeQuality } from "@/lib/tree-quality";

export const dynamic = "force-dynamic";
const path = "/admin/quality";

export default async function QualityPage({ searchParams }: {
  searchParams: Promise<{ group?: string; page?: string }>;
}) {
  await pageKeeper(path);
  const params = await searchParams;
  const [people, links, marriages] = await prisma.$transaction([
    prisma.person.findMany({
      select: { id: true, gender: true, firstName: true, lastName: true, patronymic: true,
        birthYear: true, deathYear: true, birthDateText: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
    }),
    prisma.parentChild.findMany({ select: { parentId: true, childId: true }, orderBy: { id: "asc" } }),
    prisma.marriage.findMany({ select: { personAId: true, personBId: true }, orderBy: { id: "asc" } }),
  ]);
  const names = new Map(people.map(p => [p.id, [formatFio(p), p.birthDateText || p.birthYear].filter(Boolean).join(" · ")]));
  const result = treeQuality(people, links, marriages, Number(new Date().toLocaleString("en-GB", {
    timeZone: "Europe/Moscow", year: "numeric",
  })));
  const groups = [
    { key: "relations", label: "Родственные связи", rows: result.relations,
      hint: "Проверяем повторяющиеся роли родителей, связи с самим собой и циклы в цепочках предков." },
    { key: "dates", label: "Даты", rows: result.dates,
      hint: "Сверьте порядок событий и разницу в возрасте менее 13 или более 70 лет. Приблизительные годы могут дать ложное предупреждение." },
    { key: "isolated", label: "Без связей", rows: result.isolated,
      hint: "Отдельные записи допустимы. Добавляйте родственников, только если связь известна." },
  ];
  const active = groups.find(g => g.key === params.group) ?? groups.find(g => g.rows.length) ?? groups[0];
  const pages = Math.ceil(active.rows.length / 20);
  const page = Math.max(1, Math.min(pages, Number.parseInt(params.page ?? "", 10) || 1));
  const url = (n: number) => `${path}?group=${active.key}&page=${n}`;
  return (
    <div className="admin-page">
      <header>
        <h1>Проверка древа</h1>
        <p className="admin-lead">Карточек в древе — {people.length}. Годы рождения известны у обоих участников {result.comparable} из {links.length} связей «родитель — ребёнок».</p>
        <p className="admin-meta">Отчёт обновляется при открытии. Все исправления вносятся вручную.</p>
      </header>
      <nav className="admin-actions" aria-label="Разделы проверки">
        {groups.map(g => <Link key={g.key} href={path + "?group=" + g.key}
          aria-current={g === active ? "page" : undefined}
          className={g === active ? "btn-primary" : "btn-secondary"}>{g.label} · {g.rows.length}</Link>)}
      </nav>
      <section className="grid gap-3">
        <h2>{active.label}</h2>
        <p className="admin-meta">{active.hint}</p>
        {!active.rows.length && <p>В этом разделе нет записей для проверки.</p>}
        {active.rows.slice((page-1)*20, page*20).map(({ message, ids }, i) => (
          <article className="admin-card" key={i}>
            <strong>{message}</strong>
            {ids.map(id => <Link className="text-[var(--accent)] underline underline-offset-4"
              key={id} href={`/people/${id}`}>{names.get(id)}</Link>)}
          </article>
        ))}
      </section>
      {pages > 1 && <nav className="admin-actions" aria-label="Страницы">
        {page > 1 && <Link href={url(page-1)}>← Назад</Link>}
        <span>{page} из {pages}</span>
        {page < pages && <Link href={url(page+1)}>Далее →</Link>}
      </nav>}
      <Link href="/duplicates" className="quiet-link">Проверить вероятные дубли →</Link>
    </div>
  );
}
