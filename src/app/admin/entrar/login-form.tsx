"use client";

import { useActionState } from "react";
import { Banner, Button, Field, Input } from "uizg";
import { login } from "../actions";

export function LoginForm() {
  const [state, action, pending] = useActionState(login, null);
  return (
    <form action={action} style={{ display: "grid", gap: "var(--stack-gap)", marginTop: "var(--stack-gap)" }}>
      {state && <Banner color="danger" title={state.error} />}
      <Field label="Email">
        <Input name="email" type="email" autoComplete="username" required defaultValue={state?.email} />
      </Field>
      <Field label="Palavra-passe">
        <Input name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Button type="submit" variant="fill" color="primary" size="lg" block disabled={pending}>{pending ? "A entrar…" : "Entrar"}</Button>
    </form>
  );
}
