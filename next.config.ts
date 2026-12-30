import type { NextConfig } from "next";

const config: NextConfig = {
  cacheComponents: true, // 'use cache' + tags, ver AGENTS.md
  partialPrefetching: true,
  transpilePackages: ["uizg"],
  images: { remotePatterns: [{ protocol: "https", hostname: "*.public.blob.vercel-storage.com" }] }, // fotos enviadas no admin
  // Sem isto o Next avisa em desenvolvimento em todas as páginas do admin, que leem a sessão a cada navegação.
  experimental: { instantInsights: { validationLevel: "manual-warning" } },
};

export default config;
