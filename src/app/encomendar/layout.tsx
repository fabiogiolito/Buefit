import { Portuguese } from "../portuguese";
import { ShopHeader } from "./header";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <Portuguese>
      <ShopHeader />
      {children}
    </Portuguese>
  );
}
