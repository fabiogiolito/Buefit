import { Spinner } from "uizg";

/* Mostra-se em cada navegação do admin enquanto a página lê a sessão e os dados. */
export default function Loading() {
  return <div role="status" aria-label="A carregar"><Spinner /></div>;
}
