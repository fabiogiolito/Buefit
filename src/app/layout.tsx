import type { Metadata, Viewport } from "next";
import { Baloo_2, Nunito } from "next/font/google";
import { siteUrl } from "@/lib/site-url";
import { Visits } from "./visits";
import "./globals.css";

// Só se pré-carrega o alfabeto básico, que tem os acentos portugueses. Os outros caracteres descarregam-se se aparecerem.
const baloo = Baloo_2({ subsets: ["latin"], variable: "--font-baloo" });
const nunito = Nunito({ subsets: ["latin"], variable: "--font-nunito" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Bué FIT!",
  icons: { icon: "/images/favicon.png", apple: "/images/apple-touch-icon.png" },
};

export const viewport: Viewport = { themeColor: "#F3F0E6", colorScheme: "light" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-PT" data-theme="light" data-touch="auto" className={`${baloo.variable} ${nunito.variable}`}>
      <body>{children}<Visits /></body>
    </html>
  );
}
