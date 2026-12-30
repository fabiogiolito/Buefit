import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import test from "node:test";

/* Percorre o código: uma página, action ou rota do admin que não verifique a sessão faz falhar este teste. O layout não
   chega, porque as actions e as rotas se podem chamar diretamente. Uma nova que seja pública de propósito escreve-se aqui. */
const PUBLIC = {
  pages: ["src/app/admin/entrar/page.tsx", "src/app/admin/page.tsx"], // o formulário de entrar, e um redirecionamento
  actions: [
    "src/app/admin/actions.ts login", "src/app/admin/actions.ts logout",
    "src/app/encomendar/finalizar/actions.ts submitOrder", // validado e com limites em createOrder()
    ...["saveMyAddress", "changeMyAddress"].map((name) => `src/app/encomendar/finalizar/address-actions.ts ${name}`), // só mexem nas moradas de quem tem a sessão
    ...["requestCode", "confirmCode", "enterWithCode", "leave"].map((name) => `src/app/encomendar/login-actions.ts ${name}`),
  ],
  routes: ["src/app/api/versao/route.ts GET", "src/app/api/whatsapp/route.ts GET", "src/app/api/whatsapp/route.ts POST"],
};
const FIRST = /^\s*(const \w+ = )?await requireUser\(\);/;

const files = (pattern: string) => globSync(pattern).map((path) => ({ path: path.replaceAll("\\", "/"), code: readFileSync(path, "utf8") }));
/* O nome e o corpo de cada função exportada, que acaba na primeira chaveta encostada à margem. */
const functions = (code: string) => [...code.matchAll(/^export (?:default )?async function (\w+)[^\n]*\{\n([\s\S]*?)^\}/gm)].map(([, name, body]) => ({ name, body }));
const isAdmin = (path: string) => path.startsWith("src/app/admin/");

test("todas as páginas do admin começam por requireUser()", () => {
  const pages = files("src/app/admin/**/page.tsx").filter(({ path }) => !PUBLIC.pages.includes(path));
  assert.ok(pages.length > 15);
  for (const { path, code } of pages) assert.match(functions(code).find(({ name }) => name === "Page")?.body ?? "", FIRST, path);
});

test("todas as server actions verificam a sessão, menos as públicas", () => {
  const sources = files("src/**/*.{ts,tsx}").filter(({ path, code }) => !path.includes(".test.") && /^\s*["']use server["'];?/m.test(code));
  const seen: string[] = [];
  for (const { path, code } of sources) {
    assert.match(code, /^"use server";/, `${path}: "use server" só no topo do ficheiro, para este teste a encontrar`);
    /* As das compras passam todas por change(). */
    const guarded = FIRST.test(/^async function change[^\n]*\{\n([\s\S]*?)^\}/m.exec(code)?.[1] ?? "");
    const found = functions(code);
    const exported = [...code.matchAll(/^export (?!type |interface )/gm)].length;
    assert.equal(found.length, exported, `${path}: há uma exportação que este teste não sabe ler`);
    for (const { name, body } of found) {
      const id = `${path} ${name}`;
      if (PUBLIC.actions.includes(id)) seen.push(id);
      else assert.ok(FIRST.test(body) || (guarded && /^\s*return change\(/.test(body)), `${id} não chama requireUser() na primeira linha`);
    }
  }
  assert.deepEqual(seen.sort(), [...PUBLIC.actions].sort());
});

test("todas as rotas do admin verificam a sessão, e as outras são conhecidas", () => {
  const seen: string[] = [];
  for (const { path, code } of files("src/app/**/route.ts")) {
    for (const { name, body } of functions(code)) {
      if (!isAdmin(path)) seen.push(`${path} ${name}`);
      else assert.match(body, /^\s*(await requireUser\(\);|if \(!\(await getUser\(\)\)\) return |const user = await getUser\(\);\n\s*if \(!user\) return )/, `${path} ${name}`);
    }
    assert.equal(functions(code).length, [...code.matchAll(/^export /gm)].length, `${path}: há uma exportação que este teste não sabe ler`);
  }
  assert.deepEqual(seen.sort(), [...PUBLIC.routes].sort());
  assert.match(readFileSync("src/app/api/whatsapp/route.ts", "utf8"), /if \(!validSignature\(/);
});
