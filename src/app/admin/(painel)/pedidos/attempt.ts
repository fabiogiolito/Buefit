import { unstable_rethrow } from "next/navigation";
import { toast } from "uizg";

/* Corre uma server action e avisa se falhar (rede, servidor), sem perder o que está no ecrã.
   Os redirecionamentos do Next, como o de uma sessão terminada, seguem o seu caminho. */
export async function attempt<T>(action: () => Promise<T>): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    unstable_rethrow(error);
    toast({ title: "Não foi possível guardar", description: "Verifica a ligação e tenta outra vez.", color: "danger" });
  }
}
