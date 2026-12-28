import { VillageBrand, VillageHeader } from "@/components/village-header";
import { AccountMenu } from "@/components/account-menu";
import { BottomNav } from "@/components/bottom-nav";
import { HeaderNav } from "@/components/header-nav";
import { HeaderSearch, MobileSearch } from "@/components/header-search";
import { canEdit, currentUser, isKeeper } from "@/lib/auth";
import { countPendingRequests } from "@/lib/requests";
import { villageName } from "@/lib/site";

/**
 * Шапка: слева название, разделы (не больше трёх), справа — одна кнопка
 * аккаунта. На телефоне разделы уходят в нижнюю панель. Для гостей — публичная навигация.
 */
export async function Header() {
  const user = await currentUser();
  if (!user) return <VillageHeader />;

  const personId = user.personId;
  const pending = isKeeper(user.role) ? await countPendingRequests() : 0;

  return (
    <>
      <header className="site-header">
        <div className="site-header-inner">
          <VillageBrand name={villageName() || "Камаша"} />
          <HeaderSearch />
          <HeaderNav personId={personId} loggedIn />
          <div className="site-header-end">
            <MobileSearch />
            <AccountMenu
              name={user.name}
              role={user.role}
              canEdit={canEdit(user.role)}
              personId={personId}
              pending={pending}
            />
          </div>
        </div>
      </header>
      <BottomNav personId={personId} loggedIn />
    </>
  );
}
