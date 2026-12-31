import type { Metadata } from "next";
import { Portuguese } from "../portuguese";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s · Admin Bué FIT!" },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <Portuguese>{children}</Portuguese>;
}
