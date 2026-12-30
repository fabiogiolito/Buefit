import Image from "next/image";
import Link from "next/link";
import styles from "./brand.module.css";

/* A marca: o chef ao lado do nome. No topo da homepage, da loja e dos pedidos antigos, e no rodapé. Na loja leva a frase por baixo do nome. Na própria homepage (`toTop`) desliza para o topo. */
export function Brand({ toTop, tagline }: { toTop?: boolean; tagline?: string }) {
  const logo = (
    <>
      <Image src="/images/logo.png" alt="" width={64} height={64} loading="eager" className={styles.chef} />
      <span className={styles.name}>
        <Image src="/images/wordmark.png" alt="" width={84} height={44} loading="eager" className={styles.wordmark} />
        {tagline && <span className={styles.tagline}>{tagline}</span>}
      </span>
    </>
  );
  return toTop
    ? <a href="#top" className={styles.brand} aria-label="Bué FIT!, voltar ao topo">{logo}</a>
    : <Link href="/" className={styles.brand} aria-label={`Bué FIT!, página inicial${tagline ? `. ${tagline}` : ""}`}>{logo}</Link>;
}
