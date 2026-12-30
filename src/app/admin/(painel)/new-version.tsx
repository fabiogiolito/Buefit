"use client";

import { useEffect, useState } from "react";
import { Banner, Button } from "uizg";

/* Um separador aberto fica na versão com que começou, e depois de uma migração pode deixar de gravar. Avisa, mas nunca
   recarrega sozinho: pode haver alterações por gravar. `version` é a desta página; vazia fora da Vercel. */
export function NewVersion({ version }: { version: string }) {
  const [found, setFound] = useState(false);
  useEffect(() => {
    if (!version || found) return;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/versao", { cache: "no-store" });
        const latest = response.ok ? await response.text() : "";
        if (latest && latest !== version) setFound(true);
      } catch {} // sem rede: fica para a próxima
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [version, found]);

  return (
    <div role="status" className="new-version">
      {found && <Banner color="primary" title="Há uma versão nova. Recarrega a página." actions={<Button size="sm" onClick={() => location.reload()}>Recarregar</Button>} />}
    </div>
  );
}
