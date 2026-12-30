/* npm run test:e2e -- [argumentos do Playwright]
   Do zero: apaga e recria a base de dados, importa o catálogo, cria um utilizador e um menu, faz o build e abre o site numa
   porta própria. Usa a pasta .next: depois disto, para ver o site com `npm start`, é preciso um `npm run build`. */
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import pg from "pg";
import { isLocalDatabase } from "../src/db/local.ts";

const url = new URL(process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL ?? "postgres://localhost:5432/x");
if (!process.env.E2E_DATABASE_URL) url.pathname = "/buefit_e2e";
const name = decodeURIComponent(url.pathname.slice(1));
if (!isLocalDatabase(url.href) || !/^\w+_e2e$/.test(name)) {
  console.error(`Recusado: os testes apagam a base de dados, por isso só correm numa desta máquina e com o nome a acabar em _e2e (${url.hostname}/${name}).`);
  process.exit(1);
}

const freePort = () => new Promise<number>((resolve, reject) => {
  const probe = createServer().once("error", reject).listen(0, () => {
    const { port } = probe.address() as { port: number };
    probe.close(() => resolve(port));
  });
});
const port = await freePort();
const user = { email: "e2e@exemplo.pt", password: "palavra-passe-e2e" };
const env: NodeJS.ProcessEnv = {
  ...process.env, DATABASE_URL: url.href, NEXT_PUBLIC_SITE_URL: `http://localhost:${port}`, VERCEL_DEPLOYMENT_ID: "dpl_e2e",
  E2E_URL: `http://localhost:${port}`, E2E_EMAIL: user.email, E2E_PASSWORD: user.password,
  // Vazias, e não apagadas: o Next voltava a lê-las do .env.local. Assim nunca sai nada para a Meta nem para o Blob.
  WHATSAPP_TOKEN: "", WHATSAPP_PHONE_NUMBER_ID: "", WHATSAPP_APP_SECRET: "", BLOB_READ_WRITE_TOKEN: "",
};
function run(args: string[], input?: string) {
  const { status, stdout, stderr } = spawnSync(process.execPath, args, { env, input, encoding: "utf8" });
  if (status !== 0) throw new Error(`Falhou: node ${args.join(" ")}\n${stdout}${stderr}`);
}

const admin = new pg.Client({ connectionString: Object.assign(new URL(url), { pathname: "/postgres" }).href });
await admin.connect();
await admin.query(`drop database if exists ${pg.escapeIdentifier(name)} with (force)`);
await admin.end();
run(["scripts/migrate.ts"]);
run(["scripts/seed.ts"]);
run(["scripts/create-user.ts", user.email, "Equipa de teste"], `${user.password}\n`);

/* Os menus importados podem já ter passado: cria-se um que começa no primeiro dia com entregas, com os pratos do último. */
process.env.DATABASE_URL = url.href;
const { db } = await import("../src/db/index.ts");
const { deliveryRules } = await import("../src/db/schema.ts");
const { addDays, isoWeek } = await import("../src/lib/dates.ts");
const { deliveryDays } = await import("../src/lib/delivery.ts");
const [rules] = await db.select().from(deliveryRules);
const first = deliveryDays({ rules, exceptions: [], booked: {} }).find((d) => d.available)!.date;
const { year, week } = isoWeek(first);
const pool = db.$client;
await pool.query("update weekly_menus set status = 'rascunho' where ends_on >= $1", [first]);
const { rows: [menu] } = await pool.query(`insert into weekly_menus (year, week, status, published_at, starts_on, ends_on, orders_from) values ($1, $2, 'publicado', now(), $3, $4, now() - interval '1 hour')
  on conflict (year, week) do update set status = 'publicado', starts_on = excluded.starts_on, ends_on = excluded.ends_on, orders_from = excluded.orders_from returning id`, [year, week, first, addDays(first, 6)]);
await pool.query(`insert into weekly_menu_items (menu_id, category_id, name, extra_cents, position)
  select $1, category_id, name, extra_cents, position from weekly_menu_items
  where menu_id = (select menu_id from weekly_menu_items i join weekly_menus m on m.id = i.menu_id where m.id <> $1 order by m.year desc, m.week desc limit 1)
  and not exists (select 1 from weekly_menu_items where menu_id = $1)`, [menu.id]);
await pool.end();

run(["node_modules/next/dist/bin/next", "build"]);
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], { env, stdio: ["ignore", "ignore", "inherit"] });
process.on("exit", () => server.kill());
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(1));
for (let i = 0; ; i++) {
  if (await fetch(`${env.E2E_URL}/robots.txt`).then((r) => r.ok, () => false)) break;
  if (i > 120 || server.exitCode !== null) throw new Error("O servidor não arrancou.");
  await new Promise((resolve) => setTimeout(resolve, 250));
}
const tests = spawn(process.execPath, ["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)], { env, stdio: "inherit" });
process.exit(await new Promise<number>((resolve) => tests.on("exit", (code) => resolve(code ?? 1))));
