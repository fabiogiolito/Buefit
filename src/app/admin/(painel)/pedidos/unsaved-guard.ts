import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { confirm } from "uizg";

/* O mínimo da Navigation API, que o TypeScript ainda não traz e nem todos os browsers têm. */
type NavigateEvent = Event & { navigationType: string; destination: { key: string } };
type Navigation = EventTarget & { traverseTo(key: string): void };

/* Pede confirmação antes de sair com alterações por gravar: ligações, voltar atrás, fechar ou recarregar. */
export function useUnsavedGuard(dirty: boolean, discard: () => void) {
  const router = useRouter();
  useEffect(() => {
    if (!dirty) return;
    const navigation = (window as { navigation?: Navigation }).navigation;
    let leaving = false;
    const ask = async (leave: () => void) => {
      if (!await confirm({ title: "Sair sem gravar?", description: "As alterações a este pedido perdem-se.", confirmLabel: "Sair sem gravar", cancelLabel: "Continuar a editar", danger: true })) return;
      leaving = true;
      discard(); // o Next guarda a página escondida: sem isto, as alterações reapareciam ao voltar
      leave();
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (!leaving) e.preventDefault(); };
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.("a");
      if (!link || leaving || link.target === "_blank" || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || link.origin !== location.origin) return;
      e.preventDefault();
      e.stopPropagation();
      ask(() => router.push(link.pathname + link.search));
    };
    const onNavigate = (event: Event) => {
      const e = event as NavigateEvent;
      if (e.navigationType !== "traverse" || !e.cancelable || leaving) return;
      e.preventDefault();
      ask(() => navigation!.traverseTo(e.destination.key));
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    navigation?.addEventListener("navigate", onNavigate);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
      navigation?.removeEventListener("navigate", onNavigate);
    };
  }, [dirty, discard, router]);
}
