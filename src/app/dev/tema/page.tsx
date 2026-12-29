import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ThemeDemo } from "./theme-demo";

export const metadata: Metadata = { title: "Tema", robots: { index: false } };

export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <ThemeDemo />;
}
