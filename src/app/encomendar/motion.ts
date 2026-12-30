/* Animações com a Web Animations API, trazidas do site antigo. Quem as chama não precisa de verificar
   prefers-reduced-motion. */

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const isNarrow = () => matchMedia("(max-width: 980px)").matches; // sem carrinho ao lado
const visible = (el: Element) => el.getClientRects().length > 0;
export const findVisible = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find(visible);

const clones = new Set<HTMLElement>();
export function removeClones() {
  clones.forEach((clone) => clone.remove());
  clones.clear();
}

function addClone(clone: HTMLElement) {
  clone.inert = true;
  clone.setAttribute("aria-hidden", "true");
  clones.add(clone);
  document.body.append(clone);
  return () => {
    clones.delete(clone);
    clone.remove();
  };
}

const center = (el: Element) => {
  const box = el.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

/* Uma cópia do elemento voa para o carrinho. bare: sem fundo, para a marmita. */
export function flyToCart(from: HTMLElement | null | undefined, { bare = false } = {}) {
  const target = findVisible("[data-cart-target]");
  if (!from || !target || !visible(from) || reducedMotion()) return;
  const box = from.getBoundingClientRect();
  const clone = from.cloneNode(true) as HTMLElement;
  Object.assign(clone.style, {
    position: "fixed", zIndex: "100", inset: "auto", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
    margin: "0", pointerEvents: "none", animation: "none",
  });
  if (!bare) {
    const background = getComputedStyle(from).backgroundColor;
    Object.assign(clone.style, {
      background: background === "rgba(0, 0, 0, 0)" ? "var(--color-raised)" : background, borderRadius: "var(--radius)", boxShadow: "var(--shadow)",
    });
  }
  const remove = addClone(clone);
  const a = center(from);
  const b = center(target);
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  clone.animate([
    { transform: "translate(0,0) scale(1)", opacity: 1 },
    { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 60}px) scale(0.55)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px,${dy}px) scale(0.08)`, opacity: 0.2 },
  ], { duration: 750, easing: "cubic-bezier(.5,0,.3,1)" }).onfinish = remove;
}

/* Pacote desbloqueado. No computador o aviso voa até ao centro, cresce, espera e aterra nos totais;
   em ecrãs pequenos salta no sítio e sai por baixo. onDone corre uma vez, no fim. Devolve como cancelar. */
export function celebratePack(nudge: HTMLElement, onDone: () => void): () => void {
  const bounce = (y: number, offset: number, easing: string) => ({ transform: `translateY(${y}px)`, offset, easing });
  const [up, down] = ["cubic-bezier(.2,.7,.3,1)", "cubic-bezier(.5,0,.8,.5)"];
  if (isNarrow()) {
    const animation = nudge.animate([
      bounce(0, 0, up), bounce(-90, 0.2, down), bounce(0, 0.38, up), bounce(-32, 0.5, down), bounce(0, 0.6, up), bounce(-11, 0.68, down),
      bounce(0, 0.76, "linear"),
      { transform: "translateY(0)", opacity: 1, offset: 0.86, easing: "cubic-bezier(.5,0,.9,.6)" },
      { transform: "translateY(150px)", opacity: 0, offset: 1 },
    ], { duration: 2000 });
    animation.onfinish = onDone;
    return () => animation.cancel();
  }

  /* Arco em camadas: uma anima o X, outra o Y e outra a escala, cada uma com o seu ritmo. */
  const box = nudge.getBoundingClientRect();
  const a = center(nudge);
  const target = findVisible("[data-cart-totals]");
  const b = target ? center(target) : a;
  const wrap = document.createElement("div");
  Object.assign(wrap.style, { position: "fixed", zIndex: "130", pointerEvents: "none", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px` });
  const middle = document.createElement("div");
  const card = nudge.cloneNode(true) as HTMLElement;
  card.style.margin = "0";
  middle.append(card);
  wrap.append(middle);
  const remove = addClone(wrap);
  nudge.style.visibility = "hidden";

  const [cx, cy] = [innerWidth / 2 - a.x, innerHeight * 0.42 - a.y];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const scale = Math.min(1.5, (innerWidth - 32) / box.width);
  const go = (el: HTMLElement, from: Keyframe, to: Keyframe, duration: number, easing: string, delay = 0) =>
    el.animate([from, to], { duration, easing, delay, fill: "forwards" });
  const back = 2340; // ida (340 ms) e pausa (2 s)
  go(wrap, { transform: "none" }, { transform: `translateX(${cx}px)` }, 220, "cubic-bezier(.15,.75,.25,1)");
  go(card, { transform: "none" }, { transform: `scale(${scale})` }, 230, "cubic-bezier(.2,.7,.3,1)");
  go(middle, { transform: "none" }, { transform: `translateY(${cy}px)` }, 340, "cubic-bezier(.45,0,.35,1)");
  go(card, { transform: `scale(${scale})` }, { transform: "scale(.25)" }, 280, "cubic-bezier(.45,0,.5,1)", back);
  go(middle, { transform: `translateY(${cy}px)` }, { transform: `translateY(${dy}px)` }, 300, "cubic-bezier(.15,.75,.25,1)", back);
  const landing = go(wrap, { transform: `translateX(${cx}px)`, opacity: 1 }, { transform: `translateX(${dx}px)`, opacity: 0 }, 440, "cubic-bezier(.45,0,.35,1)", back);
  const clean = () => {
    remove();
    nudge.style.visibility = "";
  };
  landing.onfinish = () => {
    clean();
    onDone();
  };
  return () => {
    landing.onfinish = null;
    clean();
  };
}
