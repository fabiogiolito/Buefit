import assert from "node:assert/strict";
import test, { afterEach, mock } from "node:test";
import { sendTemplate, sendText, whatsappMode } from "./whatsapp";

const env = { ...process.env };
const keys = { WHATSAPP_TOKEN: "segredo", WHATSAPP_PHONE_NUMBER_ID: "555", WHATSAPP_API_VERSION: "v27.0" };
const set = (values: Record<string, string>) => Object.assign(process.env, values);
afterEach(() => {
  mock.restoreAll();
  for (const key of ["NODE_ENV", ...Object.keys(keys)]) delete process.env[key];
  Object.assign(process.env, env);
});

const components = [{ type: "body", parameters: [{ type: "text", text: "123456" }] }, { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "123456" }] }];
const send = () => sendTemplate("+351911832176", "codigo_entrada", components);
const logged = () => {
  const lines: string[] = [];
  for (const level of ["info", "log", "warn", "error"] as const) mock.method(console, level, (...args: unknown[]) => lines.push(args.map(String).join(" ")));
  return () => lines.join("\n");
};

test("o modo depende do ambiente e das três chaves", () => {
  set({ NODE_ENV: "production" });
  for (const key of Object.keys(keys)) delete process.env[key];
  assert.equal(whatsappMode(), "desligado");
  set(keys);
  assert.equal(whatsappMode(), "meta");
  delete process.env.WHATSAPP_API_VERSION;
  assert.equal(whatsappMode(), "desligado");
  set({ ...keys, NODE_ENV: "development" });
  assert.equal(whatsappMode(), "consola");
});

test("fora de produção nunca chama a Meta, e a consola não mostra o telemóvel", async () => {
  set({ ...keys, NODE_ENV: "development" });
  const fetch = mock.method(globalThis, "fetch", async () => { throw new Error("não devia"); });
  const output = logged();
  assert.equal((await send()).ok, true);
  assert.equal(fetch.mock.callCount(), 0);
  assert.match(output(), /codigo_entrada: 123456$/);
  assert.doesNotMatch(output(), /911832176/);
});

test("em produção envia o corpo certo, uma só vez, e dos erros só regista o código", async () => {
  set({ ...keys, NODE_ENV: "production" });
  const output = logged();
  let reply: () => Promise<Response> = async () => Response.json({ messages: [{ id: "wamid.1" }] });
  const fetch = mock.method(globalThis, "fetch", (() => reply()) as typeof globalThis.fetch);
  assert.deepEqual(await send(), { ok: true, id: "wamid.1" });
  const [url, init] = fetch.mock.calls[0].arguments as [string, RequestInit];
  assert.equal(url, "https://graph.facebook.com/v27.0/555/messages");
  assert.equal((init.headers as Record<string, string>).Authorization, "Bearer segredo");
  assert.deepEqual(JSON.parse(String(init.body)), {
    messaging_product: "whatsapp", recipient_type: "individual", to: "351911832176", type: "template",
    template: { name: "codigo_entrada", language: { code: "pt_PT" }, components },
  });

  reply = async () => Response.json({ error: { code: 190, message: "Falhou para 351911832176" } }, { status: 401 });
  assert.deepEqual(await send(), { ok: false, error: "190" });
  reply = async () => new Response("<html>", { status: 502 });
  assert.deepEqual(await send(), { ok: false, error: "502" });
  reply = async () => { throw new DOMException("351911832176", "TimeoutError"); };
  assert.deepEqual(await send(), { ok: false, error: "timeout" });
  reply = async () => { throw new TypeError("fetch failed"); };
  assert.deepEqual(await send(), { ok: false, error: "rede" });
  assert.equal(fetch.mock.callCount(), 5);
  assert.doesNotMatch(output(), /911832176|123456|segredo/);
});

test("o aviso leva o marcador que volta no webhook, e a resposta vai para o número ou para o id de utilizador", async () => {
  set({ ...keys, NODE_ENV: "production" });
  const fetch = mock.method(globalThis, "fetch", (async () => Response.json({ messages: [{ id: "wamid.1" }] })) as typeof globalThis.fetch);
  await sendTemplate("+351911832176", "pedido_a_caminho", components, undefined, "aviso:7:1");
  await sendText("+351911832176", "Olá");
  await sendText("PT.123abc", "Olá");
  const [notice, reply, hidden] = fetch.mock.calls.map((c) => JSON.parse(String((c.arguments as unknown as [string, RequestInit])[1].body)));
  assert.deepEqual([notice.biz_opaque_callback_data, notice.template.language.code], ["aviso:7:1", "pt_PT"]);
  assert.deepEqual(reply, { messaging_product: "whatsapp", recipient_type: "individual", to: "351911832176", type: "text", text: { preview_url: false, body: "Olá" } });
  assert.deepEqual([hidden.recipient, "to" in hidden], ["PT.123abc", false]);
});
