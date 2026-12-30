"use client";

import { Banner, Button, CopyButton, Text } from "uizg";
import type { EntryLink as Entry } from "./actions";
import css from "./clientes.module.css";

/* O link acabado de criar: em Clientes, depois de um cliente novo, e no perfil. */
export function EntryLink({ entry }: { entry: Entry }) {
  return (
    <div className={css.stack}>
      <Banner color="warning" title="Guarda-o ou envia-o agora" description="Por segurança, não volta a aparecer aqui. O cliente encontra-o sempre na conversa do WhatsApp." />
      <div><Text size="sm" tone="muted">Link</Text><Text className={css.code}>{entry.link}</Text></div>
      <div><Text size="sm" tone="muted">Código de cliente</Text><Text weight="bold" className={css.code}>{entry.code}</Text></div>
      <div className={css.row}>
        <Button variant="fill" color="primary" icon="send" href={entry.whatsapp} {...{ target: "_blank", rel: "noopener noreferrer" }}>Enviar por WhatsApp</Button>
        <CopyButton value={entry.link} copiedLabel="Link copiado">Copiar link</CopyButton>
        <CopyButton value={entry.code} copiedLabel="Código copiado">Copiar código</CopyButton>
      </div>
    </div>
  );
}
