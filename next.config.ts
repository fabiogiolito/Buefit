import type { NextConfig } from "next";

const config: NextConfig = {
  cacheComponents: true, // 'use cache' + tags, ver AGENTS.md
  partialPrefetching: true,
  transpilePackages: ["uizg"],
  images: { remotePatterns: [{ protocol: "https", hostname: "*.public.blob.vercel-storage.com" }] }, // fotos enviadas no admin
  // Lidos do disco por src/lib/legacy-orders.ts, na página dos links antigos e ao importar no admin: sem isto podiam faltar na Vercel.
  outputFileTracingIncludes: { "/pedido.html": ["./data/*.js"], "/admin/pedidos/**": ["./data/*.js"] },
  // O #separador fica no browser, que o volta a aplicar ao destino.
  redirects: async () => [
    { source: "/index.html", destination: "/", permanent: true },
    { source: "/encomendar.html", destination: "/encomendar", permanent: true },
  ],
  // Em desenvolvimento, a consola mostrava os argumentos das server actions: códigos, telemóveis e moradas.
  logging: { serverFunctions: false },
  // Sem isto o Next avisa em desenvolvimento em todas as páginas do admin, que leem a sessão a cada navegação.
  experimental: { instantInsights: { validationLevel: "manual-warning" } },
};

export default config;
