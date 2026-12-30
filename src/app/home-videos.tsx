"use client";

import { useEffect, useState } from "react";

/* Os vídeos da página (`video[data-loop]`) só tocam enquanto se veem. O botão para-os todos, e ao selo também.
   Com "reduzir movimento" ficam no poster e o botão não aparece (home.module.css). */
export function HomeVideos({ className }: { className: string }) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    document.documentElement.toggleAttribute("data-motion-paused", paused);
    const videos = document.querySelectorAll<HTMLVideoElement>("video[data-loop]");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let observer: IntersectionObserver | undefined;
    const update = () => {
      observer?.disconnect();
      videos.forEach((video) => video.pause());
      if (paused || reduced.matches) return;
      observer = new IntersectionObserver((entries) => {
        for (const { isIntersecting, target } of entries) {
          const video = target as HTMLVideoElement;
          if (isIntersecting) video.play().catch(() => {}); // o browser pode recusar, por exemplo a poupar bateria
          else video.pause();
        }
      }, { threshold: 0.25 });
      videos.forEach((video) => observer!.observe(video));
    };
    update();
    reduced.addEventListener("change", update);
    return () => {
      reduced.removeEventListener("change", update);
      observer?.disconnect();
      document.documentElement.removeAttribute("data-motion-paused");
    };
  }, [paused]);

  return (
    <button type="button" className={className} onClick={() => setPaused(!paused)}>
      <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
        {paused ? <path d="M3 1v12l10-6z" /> : <path d="M2 1h4v12H2zM8 1h4v12H8z" />}
      </svg>
      {paused ? "Reproduzir vídeos" : "Pausar vídeos"}
    </button>
  );
}
