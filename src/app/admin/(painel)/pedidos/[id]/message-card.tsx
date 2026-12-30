import { Button, Card, Collapsible, CopyButton, Text } from "uizg";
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

/* O cliente já é avisado sozinho: a mensagem à mão fica recolhida, para não receber as duas. */
export const SecondMessage = ({ message }: { message: OrderMessage }) => <Collapsible title="Enviar também à mão"><MessageText message={message} /></Collapsible>;

export const MessageCard = ({ message, notified }: { message: OrderMessage; notified: boolean }) => (
  <Card title="Mensagem para o cliente">
    {notified ? <div className={css.stack}><Text>O aviso automático trata da confirmação. Vê o estado em “Avisos ao cliente”.</Text><SecondMessage message={message} /></div> : <MessageText message={message} />}
  </Card>
);
