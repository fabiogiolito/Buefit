import { useRouter } from "next/navigation";
import { useEffect } from "react";

/* Enquanto houver um aviso por sair, volta a ler a página de vez em quando, para o estado não ficar parado no ecrã. */
export function useNoticeRefresh(waiting: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 5000);
    return () => clearInterval(timer);
  }, [waiting, router]);
}
