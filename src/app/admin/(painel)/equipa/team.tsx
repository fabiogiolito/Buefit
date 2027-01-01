"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Badge, Button, Card, confirm, CopyButton, Field, Input, Modal, Text, toast } from "uizg";
import { attempt } from "../attempt";
import { PageHeader } from "../components/page-header";
import { changePassword, createUser, resetPassword, setActive, type CreateState, type PasswordState } from "./actions";
import styles from "./equipa.module.css";

type User = { id: number; name: string; email: string; active: boolean };
type Secret = { name: string; password: string };

export function Team({ users, myId }: { users: User[]; myId: number }) {
  const [secret, setSecret] = useState<Secret | null>(null);
  const activeCount = users.filter((u) => u.active).length;
  return (
    <div className={styles.page}>
      <PageHeader title="Equipa" />
      <Card title="Utilizadores">
        <ul className={styles.list}>
          {users.map((user) => <UserRow key={user.id} user={user} isMe={user.id === myId} isLast={user.active && activeCount === 1} onSecret={setSecret} />)}
        </ul>
      </Card>
      <div className={styles.forms}>
        <CreateUser onSecret={setSecret} />
        <ChangePassword />
      </div>
      <Modal open={!!secret} onClose={() => setSecret(null)} dismissible={false} hideClose size="sm" title={`Palavra-passe de ${secret?.name ?? ""}`}
        description="Só aparece desta vez. Copia-a e envia-a à pessoa, que a deve mudar depois de entrar."
        footer={<Button onClick={() => setSecret(null)}>Já guardei</Button>}>
        <div className={styles.secret}>
          <code>{secret?.password}</code>
          <CopyButton value={secret?.password ?? ""} copiedLabel="Copiada">Copiar</CopyButton>
        </div>
      </Modal>
    </div>
  );
}

function UserRow({ user, isMe, isLast, onSecret }: { user: User; isMe: boolean; isLast: boolean; onSecret: (secret: Secret) => void }) {
  const [pending, startTransition] = useTransition();
  const run = (action: () => Promise<{ error?: string } | { password: string }>, done: string) => startTransition(async () => {
    const result = await attempt(action);
    if (!result) return;
    if ("password" in result) onSecret({ name: user.name, password: result.password });
    else if (result.error) toast({ title: result.error, color: "danger" });
    else toast({ title: done, color: "success" });
  });
  const reset = async () => {
    if (await confirm({ title: `Repor a palavra-passe de ${user.name}?`, description: "A atual deixa de funcionar e as sessões abertas terminam.", confirmLabel: "Repor" }))
      run(() => resetPassword(user.id), "");
  };
  const deactivate = async () => {
    const description = isMe ? "É a tua conta: sais já do admin e só outra pessoa a pode reativar." : "Deixa de poder entrar e as sessões abertas terminam já.";
    if (await confirm({ title: `Desativar ${user.name}?`, description, confirmLabel: "Desativar", danger: true }))
      run(() => setActive(user.id, false), `${user.name} já não tem acesso`);
  };
  const hint = `ultimo-${user.id}`;
  return (
    <li className={styles.user} aria-busy={pending}>
      <div>
        <Text weight="medium">{user.name}{isMe && " (tu)"} <Badge color={user.active ? "success" : "default"} variant="flat">{user.active ? "Ativo" : "Inativo"}</Badge></Text>
        <Text size="sm" tone="muted" className={styles.email}>{user.email}</Text>
        {isLast && <Text size="sm" tone="muted" id={hint}>É o único utilizador ativo, por isso não pode ser desativado.</Text>}
      </div>
      <div className={styles.actions}>
        {!isMe && <Button size="sm" variant="ghost" aria-disabled={pending} onClick={reset}>Repor palavra-passe<span className="visually-hidden"> de {user.name}</span></Button>}
        {user.active
          ? <Button size="sm" variant="ghost" color="danger" aria-disabled={isLast || pending} aria-describedby={isLast ? hint : undefined} onClick={() => isLast || deactivate()}>Desativar<span className="visually-hidden"> {user.name}</span></Button>
          : <Button size="sm" aria-disabled={pending} onClick={() => run(() => setActive(user.id, true), `${user.name} voltou a ter acesso`)}>Reativar<span className="visually-hidden"> {user.name}</span></Button>}
      </div>
    </li>
  );
}

/* Ao falhar, o foco vai para o primeiro campo assinalado. */
function useErrorFocus(state: { errors?: object }) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.errors) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [state]);
  return form;
}

function CreateUser({ onSecret }: { onSecret: (secret: Secret) => void }) {
  const [state, action, pending] = useActionState(async (previous: CreateState, form: FormData): Promise<CreateState> => {
    const result = await createUser(previous, form);
    if (result.ok) onSecret(result.ok);
    return { errors: result.errors, values: result.values }; // a palavra-passe não fica aqui guardada
  }, {});
  const form = useErrorFocus(state);
  return (
    <Card title="Novo utilizador">
      <form ref={form} action={action} noValidate className={styles.form}>
        <Field label="Nome" hint={state.errors?.name} error={!!state.errors?.name}><Input name="name" autoComplete="off" defaultValue={state.values?.name} /></Field>
        <Field label="Email" hint={state.errors?.email ?? "Fica com acesso a todo o admin, como o resto da equipa."} error={!!state.errors?.email}><Input name="email" type="email" autoComplete="off" defaultValue={state.values?.email} /></Field>
        <div><Button type="submit" variant="fill" color="primary" disabled={pending}>{pending ? "A criar…" : "Criar utilizador"}</Button></div>
      </form>
    </Card>
  );
}

function ChangePassword() {
  const [state, action, pending] = useActionState(async (previous: PasswordState, form: FormData) => {
    const result = await changePassword(previous, form);
    if (result.ok) toast({ title: "Palavra-passe mudada", description: "As tuas outras sessões terminaram.", color: "success" });
    return result;
  }, {});
  const form = useErrorFocus(state);
  const field = (name: "current" | "next" | "repeat", label: string, autoComplete: string) => (
    <Field label={label} hint={state.errors?.[name]} error={!!state.errors?.[name]}><Input name={name} type="password" autoComplete={autoComplete} /></Field>
  );
  return (
    <Card title="Mudar a minha palavra-passe">
      <form ref={form} action={action} noValidate className={styles.form}>
        {field("current", "Palavra-passe atual", "current-password")}
        {field("next", "Nova palavra-passe", "new-password")}
        {field("repeat", "Repetir a nova", "new-password")}
        <div><Button type="submit" disabled={pending}>{pending ? "A mudar…" : "Mudar palavra-passe"}</Button></div>
      </form>
    </Card>
  );
}
