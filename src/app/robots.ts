import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/* /pedido.html fica de fora de propósito: o noindex só é lido se a página puder ser visitada. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api"] }, sitemap: `${siteUrl}/sitemap.xml` };
}
