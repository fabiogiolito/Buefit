import type { Metadata } from "next";
import Image, { getImageProps } from "next/image";
import Link from "next/link";
import { Fragment, Suspense } from "react";
import { Button } from "uizg";
import { HERO_MEDIA } from "@/db/settings";
import { canOptimize } from "@/lib/catalog";
import { formatEuro, whatsappUrl } from "@/lib/format";
import { packTable, type CategoryKind } from "@/lib/pricing";
import { getActiveMenu, getCatalog, type Catalog } from "@/server/catalog";
import { getGallery, getSettings, getZones } from "@/server/settings";
import { Brand } from "./brand";
import { HomeCarousel } from "./home-carousel";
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

/* Só se mostra o que se consegue comprar: com preço e com o que escolher. */
const onSale = (kind: CategoryKind, { priceGroups, ingredientCategories, poke }: Catalog) =>
  priceGroups.some((g) => g.kind === kind) &&
  (kind !== "poke" || (poke.types.length > 0 && poke.bases.length > 0)) &&
  (kind !== "propria" || ingredientCategories.some((c) => c.ingredients.length > 0));

export default async function Page() {
  const [{ homepage: t, contacts }, catalog, gallery, zones] = await Promise.all([
    getSettings(), getCatalog(), getGallery(), getZones(),
  ]);

  const week = catalog.priceGroups.filter((g) => g.kind === "semanal").map((group) => ({ group, size: catalog.sizes.find((s) => s.id === group.sizeId)! }));
  const shown = week.find(({ size }) => size.code === "M") ?? week[0];
  const packs = shown ? packTable([shown.group]).filter((p) => p.quantity > 1) : [];
  const poster = (src: string) => gallery.find((g) => g.url === src)?.posterUrl;
  // Um lugar vazio leva uma foto da galeria que ainda não esteja no topo; se não houver, repete-se uma da lista.
  const own = t.heroMedia.filter(Boolean);
  const spare = [...gallery.map((g) => g.url).filter((url) => !own.includes(url)), ...own];
  const heroMedia = t.heroMedia.slice(0, HERO_MEDIA).map((src, i, all) => src || spare[all.slice(0, i).filter((s) => !s).length % spare.length]).filter(Boolean);
  const whatsapp = contacts.whatsapp && whatsappUrl(contacts.whatsapp);

  return (
    <div className={styles.home}>
      <a href="#conteudo" className={styles.skip}>Saltar para o conteúdo</a>

      <header className={styles.top}>
        <Brand toTop />
        <nav className={styles.links} aria-label="Secções">
          {nav.map((link) => <a key={link.href} href={link.href}>{link.label}</a>)}
        </nav>
        <div className={styles.menuButton}><HomeMenu links={nav} /></div>
        <Button href={ORDER} variant="fill" color="primary">Encomendar</Button>
      </header>

      <main id="conteudo" tabIndex={-1}>
        <section className={`${styles.panel} ${styles.dark} ${styles.hero}`}>
          <div className={styles.heroText}>
            <h1>{t.heroTitle}</h1>
            <p className={styles.lead}>{t.heroLead}</p>
            <div className={styles.actions}>
              <Button href={ORDER} size="lg" className={styles.light}>{t.heroCta}</Button>
              <Button href="#menu" variant="outline" size="lg" className={styles.onDark}>{t.heroMenuCta}</Button>
            </div>
            {zones.length > 0 && (
              <p className={styles.zones}>Entregas em {new Intl.ListFormat("pt-PT", { type: "conjunction" }).format(zones.map((z) => z.name))}.</p>
            )}
          </div>
          <div className={styles.columns} aria-hidden="true">
            {[0, 1, 2].map((column) => (
              <div key={column} className={styles.column}>
                {[0, 1].flatMap((copy) => heroMedia.slice(column * 3, column * 3 + 3).map((src, i) => (
                  <Media key={`${copy}-${i}`} src={src} poster={poster(src)} alt="" sizes="(max-width: 860px) 32vw, 230px" preload={column + copy + i === 0} />
                )))}
              </div>
            ))}
          </div>
        </section>

        <section id="produtos" className={styles.section}>
          <h2>{t.productsTitle}</h2>
          <div className={styles.products}>
            {t.products.slice(0, products.length).map((product, i) => {
              if (!onSale(products[i].kind, catalog)) return null;
              return (
                <Link key={products[i].kind} href={products[i].href} className={styles.product}>
                  <Media src={product.imageUrl} alt={product.imageAlt} sizes="(max-width: 620px) 100vw, 33vw" />
                  <div className={styles.productText}>
                    <h3>{product.title}</h3>
                    <span className={styles.more}>{product.cta} <span aria-hidden="true">→</span></span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>

        <section id="como" className={styles.how}>
          <h2 className={styles.srOnly}>Como funciona</h2>
          <ol>
            {t.steps.map((step, i) => (
              <li key={i}>
                {chefs[i] && <Image src={chefs[i]} alt="" width={130} height={170} />}
                <h3><span aria-hidden="true">{i + 1}. </span>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        {packs.length > 0 && (
          <section id="precos" className={styles.section}>
            <div className={styles.head}>
              <div>
                <h2>{t.pricesTitle}</h2>
                <p className={styles.lead}>{t.pricesLead}</p>
              </div>
              <div className={styles.actions}>
                <Button href={ORDER} variant="fill" color="primary" size="lg">{t.pricesCta}</Button>
                <Button href={`${ORDER}#pacotes`} variant="outline" color="primary" size="lg">{t.pricesPacksCta}</Button>
              </div>
            </div>
            <ol className={styles.packs}>
              {packs.map(({ quantity, cells: [pack] }) => (
                <li key={quantity}>
                  <span>{quantity} marmitas</span>
                  <b>{formatEuro(pack!.eachCents)}</b>
                  {pack!.savingCents > 0 && <em>Poupas {formatEuro(pack!.savingCents)}</em>}
                </li>
              ))}
            </ol>
            <p className={styles.note}>Tamanho {shown.size.code}{shown.size.weightGrams ? ` (${shown.size.weightGrams} g)` : ""}. {t.packsNote}</p>
          </section>
        )}

        <section className={`${styles.panel} ${styles.story}`}>
          <Media src={t.storyVideoUrl} poster={poster(t.storyVideoUrl)} alt={t.storyVideoAlt} sizes="(max-width: 860px) 45vw, 370px" />
          <div className={`${styles.centred} ${styles.storyText}`}>
            <h2>{t.storyTitle}</h2>
            <p>{t.storyText}</p>
            <Button href={ORDER} variant="fill" size="lg">{t.storyCta}</Button>
          </div>
          <Media src={t.storyImageUrl} alt={t.storyImageAlt} sizes="(max-width: 860px) 45vw, 370px" />
        </section>

        <section id="menu" className={`${styles.section} ${styles.menu}`}>
          <Media src={t.menuImageUrl} poster={poster(t.menuImageUrl)} alt={t.menuImageAlt} sizes="(max-width: 860px) 100vw, 540px" />
          <div className={styles.menuText}>
            <h2>{t.menuTitle}</h2>
            <Suspense fallback={<div className={styles.menuLoading} role="status" aria-label="A carregar o menu" />}>
              <WeekMenu categories={catalog.categories} texts={t} />
            </Suspense>
          </div>
        </section>

        {gallery.length > 0 && (
          <section id="galeria" className={styles.section}>
            <HomeCarousel
              label={`Fotos e vídeos de ${contacts.instagramHandle}`}
              title={<div><h2>{contacts.instagramHandle}</h2><p className={styles.lead}>{t.galleryText}</p></div>}
              action={<Button href={contacts.instagramUrl} {...external} variant="outline" color="primary" size="lg" leading={<InstagramIcon />}>{t.galleryCta}</Button>}
            >
              {gallery.map((item) => (
                <a key={item.id} href={item.linkUrl || contacts.instagramUrl} {...external} aria-label={`${item.alt} (Instagram, abre noutro separador)`}>
                  <Media src={item.url} poster={item.posterUrl} alt={item.alt} sizes="(max-width: 860px) 45vw, 230px" />
                </a>
              ))}
            </HomeCarousel>
          </section>
        )}

        <section id="contacto" className={`${styles.panel} ${styles.dark} ${styles.centred} ${styles.closing}`}>
          <h2>{t.closingTitle}</h2>
          <div className={styles.actions}>
            <Button href={ORDER} size="lg" className={styles.light}>{t.heroCta}</Button>
            {whatsapp && <Button href={whatsapp} {...external} variant="outline" size="lg" className={styles.onDark}>{t.closingWhatsappCta}</Button>}
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <Brand toTop />
        <nav aria-label="Rodapé">
          <a href={contacts.instagramUrl} {...external}>Instagram</a>
          {whatsapp && <a href={whatsapp} {...external}>WhatsApp</a>}
          <Link href={ORDER}>Encomendar</Link>
        </nav>
      </footer>
      <HomeVideos className={styles.motion} />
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
      {dishes.length === 0 && texts.menuEmptyText && <div className={styles.menuCard}><p className={styles.lead}>{texts.menuEmptyText}</p></div>}
      {dishes.length > 0 && (
        <div className={styles.menuCard}>
          {meals && <ol>{meals.items.map((item) => <li key={item.id}>{item.name}</li>)}</ol>}
          {extras.map((category) => (
            <Fragment key={category.id}>
              <h3>{category.name}</h3>
              <ul>{category.items.map((item) => <li key={item.id}>{item.name}</li>)}</ul>
            </Fragment>
          ))}
        </div>
      )}
      <Button href={`${ORDER}#week`} variant="fill" color="primary" size="lg">{dishes.length ? texts.menuCta : texts.heroCta}</Button>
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
          data-loop={src} poster={getImageProps({ src: still, alt: "", width: 192, height: 256, unoptimized: !canOptimize(still) }).props.src} muted loop playsInline preload="none" tabIndex={-1}
          aria-label={alt || undefined} aria-hidden={alt ? undefined : true}
        />
      </div>
    );
  }
  // Imagens de outros domínios vão sem otimização: o next/image recusa os que não estão em next.config.ts.
  return <div className={styles.media}><Image src={src} alt={alt} fill sizes={sizes} preload={preload} fetchPriority={preload ? "high" : undefined} unoptimized={!canOptimize(src)} /></div>;
}

const InstagramIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
  </svg>
);
