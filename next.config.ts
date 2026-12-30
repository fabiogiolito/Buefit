import type { NextConfig } from "next";

/* Sem script-src: obrigava a fazer todas as páginas em cada visita e partia a proposta.html, que tem scripts na página. */
const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
];

const config: NextConfig = {
  headers: async () => [
    { source: "/:path*", headers: security },
    // O link do pedido é privado: nem o endereço passa para outros sites, nem entra num motor de busca.
    { source: "/pedido/:token", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }] },
  ],
  cacheComponents: true, // 'use cache' + tags, ver AGENTS.md
  partialPrefetching: true,
  transpilePackages: ["uizg"],
  images: { remotePatterns: [{ protocol: "https", hostname: "*.public.blob.vercel-storage.com" }], formats: ["image/avif", "image/webp"] }, // fotos enviadas no admin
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
