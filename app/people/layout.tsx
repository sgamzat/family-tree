import { TreeNavigation } from "@/components/tree-navigation";

export default function PeopleLayout({ children }: { children: React.ReactNode }) {
  return <TreeNavigation>{children}</TreeNavigation>;
}
