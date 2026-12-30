import { Button, Card, CopyButton } from "uizg";
import { whatsappUrl } from "@/lib/format";
import css from "../../components/admin.module.css";
import type { OrderMessage } from "../message";

/* A mensagem pronta a enviar. Um link, e não window.open, que os browsers bloqueiam. */
export function MessageText({ message: { phone, text } }: { message: OrderMessage }) {
  return (
    <div className={css.stack}>
      <div className={css.preview}>{text}</div>
      <div className={css.row}>
        <CopyButton value={text} copiedLabel="Mensagem copiada">Copiar mensagem</CopyButton>
        <Button icon="messageCircle" href={whatsappUrl(phone, text)} {...{ target: "_blank", rel: "noopener noreferrer" }}>Abrir WhatsApp<span className="visually-hidden"> com a mensagem (abre num separador novo)</span></Button>
      </div>
    </div>
  );
}

export const MessageCard = ({ message }: { message: OrderMessage }) => <Card title="Mensagem para o cliente"><MessageText message={message} /></Card>;
