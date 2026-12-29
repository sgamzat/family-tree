import { KinshipFinder } from "@/components/kinship-finder";
import { pageUser } from "@/lib/auth";
import { getFamily } from "@/lib/people";

export const dynamic = "force-dynamic";

export default async function KinshipPage({
  searchParams,
}: {
  searchParams: Promise<{ line?: string; from?: string; to?: string }>;
}) {
  const user = await pageUser("/kinship");
  const { from, to, line } = await searchParams;
  const [family, target] = await Promise.all([
    from ? getFamily(from) : null,
    to ? getFamily(to) : null,
  ]);

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Родство</h1>
        <p className="mt-1 text-[var(--muted)]">
          Выберите двух людей, чтобы узнать, как они связаны.
        </p>
      </div>
      <KinshipFinder
        myId={user.personId}
        initialLine={Number(line || 0)}
        initialFrom={family?.person ?? null}
        initialTo={target?.person ?? null}
      />
    </div>
  );
}
