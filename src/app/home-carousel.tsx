"use client";

import { useRef, type ReactNode } from "react";
import { Button, Carousel } from "uizg";
import styles from "./home.module.css";

/* O carrossel do uizg só tem os botões por baixo das fotos e com nomes em inglês. Estes ficam no cabeçalho, em português,
   e carregam nos dele, que estão escondidos (home.module.css): assim o avançar e o voltar ao princípio são os do componente. */
export function HomeCarousel({ title, action, label, children }: { title: ReactNode; action: ReactNode; label: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const step = (i: 0 | 1) => root.current?.querySelectorAll<HTMLButtonElement>(".carousel__step")[i]?.click();
  return (
    <div ref={root}>
      <div className={styles.head}>
        {title}
        <div className={styles.actions}>
          <div className={styles.steps}>
            <Button size="lg" variant="outline" color="primary" icon="chevronLeft" aria-label="Fotos anteriores" onClick={() => step(0)} />
            <Button size="lg" variant="outline" color="primary" icon="chevronRight" aria-label="Fotos seguintes" onClick={() => step(1)} />
          </div>
          {action}
        </div>
      </div>
      <Carousel className={styles.strip} aria-label={label} autoplay loop hideDots perView={2} minItemWidth={160}>{children}</Carousel>
    </div>
  );
}
