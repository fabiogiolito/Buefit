import type { Metadata } from "next";
import Image, { getImageProps } from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "uizg";
import { canOptimize } from "@/lib/catalog";
import { formatEuro, whatsappUrl } from "@/lib/format";
import { packTable, unitPrice, type CategoryKind } from "@/lib/pricing";
import { getActiveMenu, getCatalog, type Catalog } from "@/server/catalog";
import { getGallery, getPaymentMethods, getSettings, getZones } from "@/server/settings";
import { HomeMenu } from "./home-menu";
import { HomeVideos } from "./home-videos";
import styles from "./home.module.css";

export async function generateMetadata(): Promise<Metadata> {
  const { seo } = await getSettings();
  const { homeTitle: title, description } = seo;
  const url = seo.shareImageUrl || "/images/og.jpg";
  return {
    title, description,
    alternates: { canonical: "/" },
    openGraph: { type: "website", locale: "pt_PT", url: "/", siteName: "Bué FIT!", title, description, images: [{ url, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", title, description, images: [url] },
  };
}

const ORDER = "/encomendar";
const external = { target: "_blank", rel: "noopener" };
const nav = [
  { href: "#como", label: "Como funciona" },
  { href: "#precos", label: "Preços" },
  { href: "#menu", label: "Menu da semana" },
  { href: "#galeria", label: "Instagram" },
];
/* Pela ordem de settings.homepage.products */
const products: { kind: CategoryKind; href: string }[] = [
  { kind: "semanal", href: `${ORDER}#week` },
  { kind: "poke", href: `${ORDER}#poke` },
  { kind: "propria", href: `${ORDER}#build` },
];
const chefs = ["/images/chef_03.svg", "/images/chef_04.svg", "/images/chef_05.svg"];

/* O preço mais baixo a que se consegue comprar uma unidade, já com os extras obrigatórios. null = não está à venda. */
function startingPrice(kind: CategoryKind, { priceGroups, poke, ingredientCategories }: Catalog): number | null {
  const prices = priceGroups.filter((g) => g.kind === kind).map((g) => unitPrice(g.tiers)!);
  const cheapest = (list: { extraCents: number }[]) => Math.min(...list.map((i) => i.extraCents)); // lista vazia = Infinity
  const extras = kind === "poke" ? cheapest(poke.types) + cheapest(poke.bases)
    : kind === "propria" ? 3 * cheapest(ingredientCategories.flatMap((c) => c.ingredients)) : 0;
  const price = Math.min(...prices) + extras;
  return Number.isFinite(price) ? price : null;
}

export default async function Page() {
  const [{ homepage: t, contacts }, catalog, gallery, zones, payments] = await Promise.all([
    getSettings(), getCatalog(), getGallery(), getZones(), getPaymentMethods(),
  ]);

  const weekGroups = catalog.priceGroups.filter((g) => g.kind === "semanal");
  const weekSizes = weekGroups.map((g) => catalog.sizes.find((s) => s.id === g.sizeId)!);
  const weights = weekSizes.filter((s) => s.weightGrams).map((s) => `${s.code}: ${s.weightGrams} g`);
  const poster = (src: string) => gallery.find((g) => g.url === src)?.posterUrl;
  const whatsapp = contacts.whatsapp && whatsappUrl(contacts.whatsapp);

  return (
    <div className={styles.home}>
      <a href="#conteudo" className={styles.skip}>Saltar para o conteúdo</a>

      <header className={styles.top}>
        <Link href="/" className={styles.brand}><Image src="/images/wordmark_h.svg" alt="Bué FIT!" width={119} height={44} loading="eager" /></Link>
        <nav className={styles.links} aria-label="Secções">
          {nav.map((link) => <a key={link.href} href={link.href}>{link.label}</a>)}
        </nav>
        <div className={styles.menuButton}><HomeMenu links={nav} /></div>
        <Button href={ORDER} variant="fill" color="primary">Encomendar</Button>
      </header>

      <main id="conteudo" tabIndex={-1}>
        <section className={styles.hero}>
          <div className={styles.heroText}>
            <h1>{t.heroTitle}</h1>
            <p className={styles.lead}>{t.heroLead}</p>
            <div className={styles.actions}>
              <Button href={ORDER} variant="fill" color="primary" size="lg">{t.heroCta}</Button>
              <Button href="#menu" variant="outline" color="primary" size="lg">{t.heroMenuCta}</Button>
            </div>
            {zones.length > 0 && (
              <p className={styles.small}>Entregas em {new Intl.ListFormat("pt-PT", { type: "conjunction" }).format(zones.map((z) => z.name))}.</p>
            )}
          </div>
          <div className={styles.collage} aria-hidden="true">
            {t.heroMedia.slice(0, 3).map((src, i) => (
              <Media key={src} src={src} poster={poster(src)} alt="" sizes={i === 0 ? "(max-width: 860px) 60vw, 32vw" : "(max-width: 860px) 40vw, 20vw"} preload={i === 0} />
            ))}
            <Seal />
          </div>
        </section>

        <section id="produtos" className={styles.section}>
          <h2>{t.productsTitle}</h2>
          <div className={styles.products}>
            {t.products.slice(0, products.length).map((product, i) => {
              const price = startingPrice(products[i].kind, catalog);
              if (price === null) return null;
              return (
                <Link key={products[i].kind} href={products[i].href} className={styles.product}>
                  <Media src={product.imageUrl} alt={product.imageAlt} sizes={i === 0 ? "(max-width: 860px) 100vw, 55vw" : "(max-width: 860px) 45vw, 22vw"} />
                  <div className={styles.productText}>
                    <h3>{product.title}</h3>
                    {product.text && <p>{product.text}</p>}
                    <p className={styles.from}>desde <b>{formatEuro(price)}</b></p>
                    <span className={styles.more}>{product.cta} <span aria-hidden="true">→</span></span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        <section id="como" className={styles.how}>
          <h2>Como funciona</h2>
          <ol>
            {t.steps.map((step, i) => (
              <li key={i}>
                {chefs[i] && <Image src={chefs[i]} alt="" width={200} height={260} />}
                <div>
                  <h3><span aria-hidden="true">{i + 1}. </span>{step.title}</h3>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {weekGroups.length > 0 && (
          <section id="precos" className={`${styles.section} ${styles.prices}`}>
            <div className={styles.pricesIntro}>
              <h2>{t.pricesTitle}</h2>
              <p className={styles.lead}>{t.pricesLead}</p>
              <div className={styles.actions}>
                <Button href={ORDER} variant="fill" color="primary" size="lg">{t.pricesCta}</Button>
                <Button href={`${ORDER}#pacotes`} variant="outline" color="primary" size="lg">{t.pricesPacksCta}</Button>
              </div>
            </div>
            <div>
              <table className={styles.table}>
                <caption className={styles.srOnly}>Preço por marmita do menu da semana, por quantidade e tamanho</caption>
                <thead>
                  <tr>
                    <th scope="col">Marmitas</th>
                    {weekSizes.map((size) => <th key={size.id} scope="col">Tamanho {size.code}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {packTable(weekGroups).map(({ quantity, cells }) => (
                    <tr key={quantity}>
                      <th scope="row">{quantity}</th>
                      {cells.map((cell, i) => (
                        <td key={weekSizes[i].id}>
                          {cell ? <b>{formatEuro(cell.eachCents)}</b> : "–"}
                          {cell && cell.savingCents > 0 && <small>poupas {formatEuro(cell.savingCents)}</small>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className={styles.small}>
                {t.pricesNote && <p>{t.pricesNote}</p>}
                {weights.length > 0 && <p>{weights.join(" · ")}</p>}
                {payments.length > 0 && <p>Pagamento: {payments.map((p) => p.name).join(" · ")}</p>}
              </div>
            </div>
          </section>
        )}

        <section className={styles.story}>
          <Media src={t.storyVideoUrl} poster={poster(t.storyVideoUrl)} alt={t.storyVideoAlt} sizes="(max-width: 860px) 45vw, 25vw" />
          <div className={styles.storyText}>
            <h2>{t.storyTitle}</h2>
            <p>{t.storyText}</p>
            <Button href={ORDER} variant="fill" size="lg">{t.storyCta}</Button>
          </div>
          <Media src={t.storyImageUrl} alt={t.storyImageAlt} sizes="(max-width: 860px) 45vw, 25vw" />
        </section>

        <section id="menu" className={styles.section}>
          <div className={styles.board}>
            <div className={styles.boardHead}>
              <h2>{t.menuTitle}</h2>
              <div className={styles.pinned}><Media src={t.menuImageUrl} alt={t.menuImageAlt} sizes="220px" /></div>
            </div>
            <Suspense fallback={<div className={styles.menuLoading} role="status" aria-label="A carregar o menu" />}>
              <WeekMenu categories={catalog.categories} texts={t} />
            </Suspense>
          </div>
        </section>

        {gallery.length > 0 && (
          <section id="galeria" className={styles.gallery}>
            <div className={styles.galleryHead}>
              <div>
                <h2>{contacts.instagramHandle}</h2>
                <p className={styles.lead}>{t.galleryText}</p>
              </div>
              <Button href={contacts.instagramUrl} {...external} variant="outline" color="primary" size="lg">{t.galleryCta}</Button>
            </div>
            <ul className={styles.strip}>
              {gallery.map((item) => (
                <li key={item.id}>
                  <a href={item.linkUrl || contacts.instagramUrl} {...external} aria-label={`${item.alt} (Instagram, abre noutro separador)`}>
                    <Media src={item.url} poster={item.posterUrl} alt={item.alt} sizes="(max-width: 860px) 70vw, 340px" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section id="contacto" className={styles.closing}>
          <div>
            <h2>{t.closingTitle}</h2>
            <div className={styles.actions}>
              <Button href={ORDER} size="lg">{t.heroCta}</Button>
              {whatsapp && <Button href={whatsapp} {...external} variant="outline" size="lg" className={styles.onDark}>{t.closingWhatsappCta}</Button>}
            </div>
          </div>
          {zones.length > 0 && (
            <div>
              <h3>Zonas e taxas de entrega</h3>
              <dl className={styles.zones}>
                {zones.map((zone) => <div key={zone.id}><dt>{zone.name}</dt><dd>{zone.feeCents ? formatEuro(zone.feeCents) : "grátis"}</dd></div>)}
              </dl>
            </div>
          )}
        </section>
      </main>

      <footer className={styles.footer}>
        <Image src="/images/wordmark_h.svg" alt="Bué FIT!" width={165} height={61} />
        <nav aria-label="Rodapé">
          <a href={contacts.instagramUrl} {...external}>Instagram</a>
          {whatsapp && <a href={whatsapp} {...external}>WhatsApp</a>}
          <Link href={ORDER}>Encomendar</Link>
        </nav>
      </footer>
      <HomeVideos className={styles.pause} />
    </div>
  );
}

/* O menu depende da hora, por isso é a única parte da página que se faz em cada visita. */
async function WeekMenu({ categories, texts }: { categories: Catalog["categories"]; texts: { menuCta: string; heroCta: string; menuEmptyText: string } }) {
  const menu = await getActiveMenu();
  const dishes = categories
    .map((category) => ({ ...category, items: menu?.items.filter((i) => i.categoryId === category.id) ?? [] }))
    .filter((category) => category.items.length > 0);
  const meals = dishes.find((c) => c.kind === "semanal");
  const extras = dishes.filter((c) => c !== meals);
  return (
    <>
      {dishes.length === 0 && texts.menuEmptyText && <p className={styles.lead}>{texts.menuEmptyText}</p>}
      {meals && <ol className={styles.meals}>{meals.items.map((item) => <li key={item.id}>{item.name}</li>)}</ol>}
      {extras.length > 0 && (
        <div className={styles.extras}>
          {extras.map((category) => (
            <div key={category.id}>
              <h3>{category.name}</h3>
              <ul>{category.items.map((item) => <li key={item.id}>{item.name}</li>)}</ul>
            </div>
          ))}
        </div>
      )}
      <Button href={`${ORDER}#week`} size="lg">{dishes.length ? texts.menuCta : texts.heroCta}</Button>
    </>
  );
}

/* Foto ou vídeo, a preencher o espaço que o CSS lhe der. Sem `alt` é decorativo. */
function Media({ src, poster, alt, sizes, preload }: { src: string; poster?: string | null; alt: string; sizes: string; preload?: boolean }) {
  if (/\.(mp4|webm|mov)$/i.test(src)) {
    const still = poster ?? src.replace(/\.\w+$/, ".poster.jpg");
    return (
      <div className={styles.media}>
        <video
          data-loop src={src} poster={getImageProps({ src: still, alt: "", width: 320, height: 400, unoptimized: !canOptimize(still) }).props.src} muted loop playsInline preload="none" tabIndex={-1}
          aria-label={alt || undefined} aria-hidden={alt ? undefined : true}
        />
      </div>
    );
  }
  // Imagens de outros domínios vão sem otimização: o next/image recusa os que não estão em next.config.ts.
  return <div className={styles.media}><Image src={src} alt={alt} fill sizes={sizes} preload={preload} fetchPriority={preload ? "high" : undefined} unoptimized={!canOptimize(src)} /></div>;
}

/* O selo das tampas: o chef no centro e o nome a rodar à volta. Roda o SVG inteiro, e não o texto dentro dele, para não se redesenhar a cada instante. */
function Seal() {
  return (
    <div className={styles.seal}>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="100" cy="100" r="98" />
        <path id="selo" d="M100 100m-76 0a76 76 0 1 1 152 0a76 76 0 1 1-152 0" fill="none" />
        <text><textPath href="#selo" textLength="470">BuéFit · BuéFit · BuéFit · BuéFit · </textPath></text>
      </svg>
      <Image src="/images/logo.svg" alt="" width={110} height={110} />
    </div>
  );
}
