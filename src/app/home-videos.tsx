"use client";

import { useEffect, useState } from "react";

/* O mesmo vídeo aparece em vários sítios da página: descarrega-se uma vez, quando o primeiro se vê, e serve para todos.
   ponytail: só começa a tocar com o ficheiro inteiro; se os vídeos passarem de alguns MB, convém transmiti-los em partes. */
const files = new Map<string, Promise<string>>();
function load(url: string) {
  let file = files.get(url);
  if (!file) {
    file = fetch(url, { priority: "low" })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        return URL.createObjectURL(await response.blob());
      })
      .catch(() => url); // outro site pode não deixar ler o ficheiro: fica com o browser
    files.set(url, file);
  }
  return file;
}

/* Os vídeos da página (`video[data-loop]`) só tocam enquanto se veem. Com "reduzir movimento" ficam na capa e as colunas do topo
   paradas, e só então aparece o botão, para quem mesmo assim os quiser ver (home.module.css). */
export function HomeVideos({ className }: { className: string }) {
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    document.documentElement.toggleAttribute("data-motion-allowed", allowed);
    const videos = document.querySelectorAll<HTMLVideoElement>("video[data-loop]");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const visible = new Set<HTMLVideoElement>();
    let observer: IntersectionObserver | undefined;
    const play = async (video: HTMLVideoElement) => {
      if (!video.src) {
        const src = await load(video.dataset.loop!);
        if (!video.src) video.src = src;
      }
      if (visible.has(video)) video.play().catch(() => {}); // o browser pode recusar, por exemplo a poupar bateria
    };
    const update = () => {
      observer?.disconnect();
      visible.clear();
      videos.forEach((video) => video.pause());
      if (reduced.matches && !allowed) return;
      observer = new IntersectionObserver((entries) => {
        for (const { isIntersecting, target } of entries) {
          const video = target as HTMLVideoElement;
          if (isIntersecting) {
            visible.add(video);
            void play(video);
          } else {
            visible.delete(video);
            video.pause();
          }
        }
      }, { threshold: 0.25 });
      videos.forEach((video) => observer!.observe(video));
    };
    update();
    reduced.addEventListener("change", update);
    return () => {
      reduced.removeEventListener("change", update);
      observer?.disconnect();
      visible.clear();
      document.documentElement.removeAttribute("data-motion-allowed");
    };
  }, [allowed]);

  return (
    <button type="button" className={className} onClick={() => setAllowed(!allowed)}>
      <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
        {allowed ? <path d="M2 1h4v12H2zM8 1h4v12H8z" /> : <path d="M3 1v12l10-6z" />}
      </svg>
      {allowed ? "Parar movimento" : "Ver em movimento"}
    </button>
  );
}
