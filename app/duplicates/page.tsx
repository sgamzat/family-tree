import { DuplicatesBoard } from "@/components/duplicates-board";
import { pageUser, isKeeper } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function DuplicatesPage() {
  const user = await pageUser("/duplicates");

  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{isKeeper(user.role) ? "Вероятные дубли" : "Сообщить о дубле"}</h1>
        <p className="mt-1 text-[var(--muted)]">
          {user.role === "owner" ? "Сравните обе записи. Сохраните карточку с верными датами и привязанным аккаунтом. Перед объединением создаётся снимок."
            : "Выберите две карточки одного человека. Решение об объединении принимает владелец."}
        </p>
      </div>
      <DuplicatesBoard owner={user.role === "owner"} keeper={isKeeper(user.role)} />
    </div>
  );
}
