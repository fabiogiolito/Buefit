"use client";

import { Children, useState, type ReactNode } from "react";
import { Button, Carousel, LocaleProvider } from "uizg";
import styles from "./home.module.css";

const labels = {
  carouselRole: "carrossel", slide: "foto",
  countOf: (n: number | string, total: number | string) => `${n} de ${total}`,
  slidesShown: (first: number, last: number, total: number) => `Fotos ${first} a ${last} de ${total}`,
};

/* As setas ficam no cabeçalho, ao lado do botão do Instagram. As do uizg, por baixo das fotos, estão escondidas (home.module.css). */
export function HomeCarousel({ title, action, label, children }: { title: ReactNode; action: ReactNode; label: string; children: ReactNode }) {
  const [index, setIndex] = useState(0);
  const count = Children.count(children);
  const step = (by: number) => setIndex((index + by + count) % count);
  return (
    <div>
      <div className={styles.head}>
        {title}
        <div className={styles.actions}>
          <div className={styles.steps}>
            <Button size="lg" variant="outline" color="primary" icon="chevronLeft" aria-label="Fotos anteriores" onClick={() => step(-1)} />
            <Button size="lg" variant="outline" color="primary" icon="chevronRight" aria-label="Fotos seguintes" onClick={() => step(1)} />
          </div>
          {action}
        </div>
      </div>
      <LocaleProvider locale="pt-PT" labels={labels}>
        <Carousel className={styles.strip} aria-label={label} autoplay loop="seamless" index={index} onIndexChange={setIndex} hideDots perView={2} minItemWidth={160}>{children}</Carousel>
      </LocaleProvider>
    </div>
  );
}
