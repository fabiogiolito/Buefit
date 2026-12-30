import { expect, type Page } from "@playwright/test";
import pg from "pg";
import { formatEuro } from "../src/lib/format.ts";

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
export const query = async <T extends pg.QueryResultRow>(sql: string, values: unknown[] = []) => (await pool.query<T>(sql, values)).rows;

/* O valor por extenso, tal como se vê: "7,60 €", com o espaço que o formato português usa. */
export const euro = formatEuro;
export const cents = (text: string) => Math.round(Number(text.match(/(\d[\d\s.]*,\d{2})/)![1].replace(/[\s.]/g, "").replace(",", ".")) * 100);

/* Cada cliente e cada endereço IP usam-se uma vez só, para os limites de pedidos e de códigos não apanharem os outros cenários. */
let count = 0;
const unique = () => Date.now() % 1e6 + count++;
export const newPhone = () => `91${String(unique()).padStart(7, "0")}`;
export const newIp = (page: Page) => page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${unique() % 250}.${unique() % 250}.${unique() % 250}` });

export async function login(page: Page) {
  await page.goto("/admin/entrar");
  await page.getByLabel("Email").fill(process.env.E2E_EMAIL!);
  await page.locator("[name=password]").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).not.toHaveURL(/entrar/);
}

export type Order = { id: number; reference: string; token: string; deliveryDate: string; totalCents: number; status: string };
export const orderByToken = async (token: string) =>
  (await query<Order>(`select id, reference, token, delivery_date::text as "deliveryDate", total_cents as "totalCents", status from orders where token = $1`, [token]))[0];

/* O WhatsApp verifica-se pelo endereço: a página não chega a abrir. */
export const withoutWhatsApp = (page: Page) => page.context().route(/wa\.me|whatsapp\.com/, (route) => route.abort());

/* A loja só mostra os dias de uma semana: os pedidos dos cenários anteriores não os podem deixar cheios. */
export const freeDays = async () => {
  await query("update orders set status = 'arquivado' where status <> 'arquivado'");
  await query("delete from delivery_exceptions");
};

/* Os dias que se podem escolher ao finalizar. */
export const openDays = (page: Page) => page.locator("label").filter({ has: page.locator("[data-date]"), visible: true });
export const paymentOptions = (page: Page) => page.getByRole("group", { name: "Como queres pagar?" }).filter({ visible: true }).locator("label");

/* Só o que se vê: o Next guarda escondida a página anterior, que também tem estes. */
export const totals = (page: Page) => page.locator("[data-cart-totals]").filter({ visible: true });
export const zoneField = (page: Page) => page.getByLabel("Zona de entrega").filter({ visible: true });

/* Os dados do cliente em /encomendar/finalizar. O dia e o método são os primeiros que se podem escolher. */
export async function fillCheckout(page: Page, { name, phone, address = "Rua das Flores 12, 3.º Esq." }: { name: string; phone: string; address?: string }) {
  await openDays(page).first().click();
  await expect(openDays(page).first().getByRole("radio")).toBeChecked();
  await page.getByLabel("Telemóvel").fill(phone);
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await page.getByLabel("Morada").fill(address);
  await zoneField(page).selectOption({ index: 1 });
  await paymentOptions(page).first().click();
}
export async function confirmOrder(page: Page): Promise<Order> {
  await page.getByRole("button", { name: "Confirmar pedido" }).click();
  await page.waitForURL(/\/pedido\/[\w-]+\?novo=1/);
  await expect(page.getByRole("heading", { name: /^Pedido #\w{6} registado\.$/ })).toBeVisible();
  return orderByToken(new URL(page.url()).pathname.split("/").pop()!);
}
export async function addDessert(page: Page) {
  await page.goto("/encomendar#extras");
  await page.getByRole("tabpanel", { name: "Sobremesas" }).getByRole("button", { name: /^Adicionar / }).first().click();
}

/* Um pedido simples, só com uma sobremesa. */
export async function placeOrder(page: Page, name: string, phone = newPhone()) {
  await withoutWhatsApp(page);
  await newIp(page);
  await addDessert(page);
  await page.goto("/encomendar/finalizar");
  await fillCheckout(page, { name, phone });
  return confirmOrder(page);
}
