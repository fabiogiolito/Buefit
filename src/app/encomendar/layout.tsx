import { ShopHeader } from "./header";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ShopHeader />
      {children}
    </>
  );
}
