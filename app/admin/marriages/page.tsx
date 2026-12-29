import Link from "next/link";
import { pageOwner } from "@/lib/auth";
import { marriageReviews } from "@/lib/parent-marriages";
import { MarriageActions } from "@/components/marriage-actions";

export default async function MarriageReviewPage({ searchParams }: {
  searchParams: Promise<{ skipped?: string; page?: string }>;
}) {
  await pageOwner("/admin/marriages");
  const params = await searchParams;
  const skipped = params.skipped === "1";
  const all = await marriageReviews();
  const pending = all.filter(row => !row.skipped).length;
  const rows = all.filter(row => row.skipped === skipped);
  const pages = Math.ceil(rows.length / 20);
  const page = Math.max(1, Math.min(pages, Number.parseInt(params.page ?? "1",10) || 1));
  const url = (n: number) => `/admin/marriages?skipped=${+skipped}&page=${n}`;
  return (
    <div className="admin-page">
      <Link href="/admin" className="quiet-link">← Управление</Link>
      <h1>Проверка браков</h1>
      <p>У этих людей есть общие дети, но брак в древе не указан. Подтверждайте брак, только если он вам известен.</p>
      <nav className="admin-actions" aria-label="Статус проверки">
        <Link className={skipped ? "btn-secondary" : "btn-primary"} href="/admin/marriages">К проверке · {pending}</Link>
        <Link className={skipped ? "btn-primary" : "btn-secondary"} href="/admin/marriages?skipped=1">Без изменений · {all.length - pending}</Link>
      </nav>
      {!rows.length && <p>{skipped ? "Здесь пока нет пар." : "Все пары проверены."}</p>}
      {rows.slice((page-1)*20,page*20).map(({parents:[a,b],children}) => (
        <section key={a.id + ":" + b.id} className="admin-card grid gap-3">
          <h2><Link href={`/people/${a.id}`}>{a.name}</Link> и <Link href={`/people/${b.id}`}>{b.name}</Link></h2>
          <p>{children.length === 1 ? "Общий ребёнок" : "Общие дети"} · {children.join(", ")}</p>
          <MarriageActions a={a.id} b={b.id} skipped={skipped} />
        </section>
      ))}
      {pages > 1 && <nav className="admin-actions">
        {page > 1 && <Link href={url(page-1)}>← Назад</Link>}
        <span>{page} из {pages}</span>
        {page < pages && <Link href={url(page+1)}>Далее →</Link>}
      </nav>}
    </div>
  );
}
