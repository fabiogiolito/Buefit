import { expect, test } from "@playwright/test";
import { addDays, formatDate, isoWeek } from "../src/lib/dates.ts";
import { cents, confirmOrder, euro, freeDays, fillCheckout, login, newIp, newPhone, orderByToken, query, totals, withoutWhatsApp, zoneField, type Order } from "./helpers.ts";

test.beforeAll(freeDays);

/* A mesma encomenda, do cliente à entrega. */
test.describe.configure({ mode: "serial" });

const customer = { name: "Joana Encomenda", phone: newPhone() };
let order: Order;
let dish = "", dessert = "", custom = "", poke = "";
let confirmation = "";

test("1. encomendar de todos os tipos", async ({ page }) => {
  await withoutWhatsApp(page);
  await newIp(page);
  await page.goto("/encomendar");
  const tab = (name: string) => page.getByRole("tabpanel", { name });
  let expected = 0;

  const dishes = await tab("Menu da semana").getByRole("button", { name: /^Adicionar marmita \d+, tamanho M/ }).count();
  await tab("Menu da semana").getByRole("button", { name: /^Adicionar todos .* tamanho M$/ }).click();
  await expect(page.getByRole("status").filter({ hasText: `${dishes} pratos na encomenda.` })).toBeAttached();
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  const meal = tab("Menu da semana").getByRole("button", { name: /^Adicionar marmita 1, tamanho M/ });
  expected += 2 * cents((await meal.getAttribute("aria-label"))!);
  dish = (await tab("Menu da semana").getByRole("listitem").filter({ has: page.getByRole("button", { name: /^Adicionar marmita 1, tamanho M/ }) }).getByRole("paragraph").innerText()).split("\n")[0].trim();
  await meal.click();
  await meal.click();

  await page.goto("/encomendar#extras");
  const sweet = tab("Sobremesas").getByRole("button", { name: /^Adicionar / }).first();
  const label = (await sweet.getAttribute("aria-label"))!;
  dessert = label.replace(/^Adicionar (.+), [^,]+,\d+.*$/, "$1");
  expected += cents(label);
  await sweet.click();

  await page.goto("/encomendar#poke");
  await tab("Poke bowls").getByRole("group", { name: /^Base/ }).locator("label").first().click();
  const options = tab("Poke bowls").getByRole("group", { name: /^Ingredientes/ }).locator("label");
  for (let i = 0; i < 6; i++) await options.nth(i).click(); // mais um do que os incluídos
  await expect(tab("Poke bowls").getByText("+1 adicional")).toBeVisible();
  poke = (await tab("Poke bowls").getByRole("heading", { name: /^Poke de/ }).innerText()).trim();
  expected += cents(await tab("Poke bowls").getByText("Total do poke").locator("..").innerText());
  await tab("Poke bowls").getByRole("button", { name: "Adicionar à encomenda" }).click();

  await page.goto("/encomendar#build");
  await tab("Monta a tua").getByRole("button", { name: "Surpreende-me" }).click();
  await expect(tab("Monta a tua").getByText("Resumo · escolhe o tamanho")).toBeVisible();
  expected += cents(await tab("Monta a tua").locator("b[aria-live]").innerText());
  await tab("Monta a tua").getByRole("button", { name: "Adicionar à encomenda" }).click();

  if (page.viewportSize()!.width < 981) await page.getByRole("button", { name: "Ver encomenda, itens: 5" }).click();
  const cart = page.getByLabel("Carrinho").filter({ visible: true }).first();
  await expect(cart.getByRole("listitem")).toHaveCount(4);
  await cart.getByRole("link", { name: "Escolher dia e finalizar" }).click();

  await page.waitForURL("**/finalizar");
  await fillCheckout(page, customer);
  await page.getByLabel("Notas (opcional)").fill("Sem coentros, por favor");
  const zone = await zoneField(page).locator("option:checked").innerText();
  expected += cents(zone);
  await expect(totals(page)).toContainText(euro(expected));
  order = await confirmOrder(page);

  expect(order.totalCents).toBe(expected);
  expect(order.status).toBe("criado");
  await expect(totals(page)).toContainText(euro(expected));
  for (const text of [dish, dessert, poke, formatDate(order.deliveryDate)]) await expect(page.getByRole("main")).toContainText(text);
  const link = new URL((await page.getByRole("link", { name: "Enviar no WhatsApp" }).getAttribute("href"))!);
  expect(link.origin).toBe("https://wa.me");
  expect(link.searchParams.get("text")).toContain(`#${order.reference}`);
  expect(link.searchParams.get("text")).toContain(`/pedido/${order.token}`);
  await page.goto("/encomendar/finalizar");
  await expect(page.getByText("A tua encomenda está vazia.")).toBeVisible();
  [{ name: custom }] = await query<{ name: string }>("select i.name from order_items i join categories c on c.id = i.category_id where order_id = $1 and c.kind = 'propria'", [order.id]);
  confirmation = await (await page.request.get(`/pedido/${order.token}`)).text();
  expect(confirmation).not.toContain(customer.phone); // o link pode ser reencaminhado
});

test("2. da receção à entrega, no admin", async ({ page }) => {
  await login(page);
  await page.goto(`/admin/pedidos?q=${order.reference}`);
  await page.goto(`/admin/pedidos/${order.id}`);
  const main = page.getByRole("main");
  await expect(main).toContainText(`#${order.reference}`);
  await expect(main).toContainText(euro(order.totalCents));
  await expect(main.getByText("Sem coentros, por favor").first()).toBeVisible();

  await main.getByRole("button", { name: /^Confirmar/ }).click();
  const dialog = page.getByRole("dialog", { name: /Confirmar|confirmado/ });
  await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(dialog).toContainText(`Pedido confirmado para ${formatDate(order.deliveryDate)}`);
  await expect(dialog).toContainText(`/pedido/${order.token}`);
  await dialog.getByRole("button", { name: "Fechar" }).click();
  await main.getByRole("button", { name: /^Iniciar preparação/ }).click();
  await expect(main.getByRole("button", { name: /^Marcar entregue/ })).toBeVisible();
  expect((await orderByToken(order.token)).status).toBe("em_preparacao");
});

test("3. cozinha, agenda, estatísticas e CSV com as quantidades certas", async ({ page }) => {
  await login(page);
  await page.goto(`/admin/cozinha?dia=${order.deliveryDate}`);
  const row = (name: string) => page.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) }).first();
  await expect(row(dish).getByRole("cell").last()).toHaveText("2");
  await expect(row(dessert).getByRole("cell").last()).toHaveText("1");
  await expect(page.getByRole("main")).toContainText("Sem coentros, por favor");

  await page.goto(`/admin/agenda/${order.deliveryDate}`);
  await expect(page.getByRole("main")).toContainText(customer.name);

  await page.goto(`/admin/pedidos/${order.id}`);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: /^Marcar entregue/ }).click();
  await expect.poll(async () => (await orderByToken(order.token)).status).toBe("entregue");
  await expect(main.getByText("Entregue: etapa atual")).toBeVisible();
  await main.getByRole("button", { name: "Registar pagamento" }).click();
  await main.getByLabel("Método").selectOption({ index: 1 });
  await main.getByRole("form", { name: "Alterar o pagamento" }).getByText("Pago", { exact: true }).click();
  expect(await query("select 1 from orders where id = $1 and payment_status = 'pago'", [order.id])).toHaveLength(0); // só ao gravar
  await main.getByRole("button", { name: "Gravar pagamento" }).click();
  await expect.poll(async () => (await query("select 1 from orders where id = $1 and payment_status = 'pago' and paid_at is not null and payment_method_id is not null", [order.id])).length).toBe(1);
  await expect(main.getByRole("button", { name: "Alterar pagamento" })).toBeVisible();

  const period = `de=${order.deliveryDate}&ate=${order.deliveryDate}`;
  const [{ total }] = await query<{ total: number }>("select sum(total_cents)::int as total from orders where delivery_date = $1 and status not in ('criado', 'cancelado')", [order.deliveryDate]);
  await page.goto(`/admin/estatisticas?${period}`);
  await expect(page.getByRole("main")).toContainText(euro(total));
  const csv = async (kind: string) => page.evaluate(async (url) => (await fetch(url)).text(), `/admin/exportar/${kind}?${period}`);
  const [orders, items] = [await csv("pedidos"), await csv("itens")];
  const line = orders.split(/\r?\n/).find((l) => l.includes(order.reference))!;
  expect(line).toContain(customer.name);
  expect(line).toContain((order.totalCents / 100).toFixed(2).replace(".", ","));
  const own = items.split(/\r?\n/).filter((l) => l.includes(order.reference));
  expect(own).toHaveLength(4);
  for (const name of [dish, dessert, poke, custom]) expect(own.some((l) => l.includes(name))).toBe(true);
  expect(own.find((l) => l.includes(dish))).toMatch(/;2;/);
});

test("4. mudar um preço e publicar um menu aparece logo no site", async ({ page }) => {
  await login(page);
  await page.goto("/admin/precos");
  const price = page.getByLabel("Menu da semana M, preço de 1 unidade");
  const next = cents(await price.inputValue()) + 10;
  await price.fill((next / 100).toFixed(2).replace(".", ","));
  await page.getByRole("button", { name: "Gravar Menu da semana M", exact: true }).click();
  await expect(page.getByText("Já estão no site.").first()).toBeVisible();

  // Um tamanho novo nasce com os dois preços e ativa-se sem mais nada; fica escondido outra vez para os outros cenários.
  const code = `T${Date.now() % 100000}`;
  await page.getByRole("button", { name: "Novo tamanho" }).click();
  const size = page.getByRole("dialog", { name: "Novo tamanho" });
  await size.getByLabel("Nome").fill(code);
  await size.getByLabel("Peso em gramas").fill("250");
  await size.getByLabel("Preço de 1 marmita: Menu da semana").fill("6,00");
  await size.getByRole("button", { name: "Gravar" }).click();
  await expect(size.getByLabel("Preço de 1 marmita: Personalizado")).toHaveAttribute("aria-invalid", "true");
  await size.getByLabel("Preço de 1 marmita: Personalizado").fill("7,00");
  await size.getByRole("button", { name: "Gravar" }).click();
  await expect(page.getByLabel(`Menu da semana ${code}, preço de 1 unidade`)).toHaveValue("6,00");
  await expect(page.getByLabel(`Personalizado ${code}, preço de 1 unidade`)).toHaveValue("7,00");
  const active = page.getByRole("switch", { name: `${code} ativo no site` });
  await active.press("Space");
  await expect(page.getByText(`${code}: ativo no site.`).first()).toBeVisible();
  await active.press("Space");
  await expect(page.getByText(`${code}: escondido do site.`).first()).toBeVisible();

  const [{ last }] = await query<{ last: string }>("select max(ends_on)::text as last from weekly_menus where status = 'publicado'");
  const [startsOn, endsOn] = [addDays(last, 1), addDays(last, 7)];
  const { year, week } = isoWeek(startsOn);
  await page.goto("/admin/menu");
  await page.getByRole("button", { name: "Novo menu" }).click();
  const dialog = page.getByRole("dialog", { name: "Novo menu" });
  await dialog.getByLabel("Semana", { exact: true }).selectOption(`${year}-${String(week).padStart(2, "0")}`);
  await dialog.getByLabel("Primeiro dia de entrega").fill(startsOn);
  await dialog.getByLabel("Último dia de entrega").fill(endsOn);
  await dialog.getByLabel("Aceita encomendas a partir de").fill("2026-01-01T09:00");
  await dialog.getByLabel("Conteúdo").selectOption({ index: 1 });
  await dialog.getByRole("button", { name: "Criar rascunho" }).click();
  await page.waitForURL(/\/admin\/menu\/\d{4}-\d{2}/);
  const name = `Prato novo de teste ${Date.now()}`;
  await page.getByLabel("Prato 1", { exact: true }).fill(name);
  await page.getByRole("heading", { name: "Datas" }).click();
  await page.getByRole("button", { name: "Gravar e publicar" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Publicar", exact: true }).click();
  await expect(page.getByText("Menu publicado.").first()).toBeVisible();

  await page.goto("/encomendar");
  await expect(page.getByRole("tabpanel")).toContainText(name);
  await expect(page.getByRole("button", { name: /^Adicionar marmita 1, tamanho M/ })).toHaveAccessibleName(`Adicionar marmita 1, tamanho M, ${euro(next)}`);
  await page.goto("/");
  await expect(page.locator("#menu")).toContainText(name);

  await page.goto(`/pedido/${order.token}`);
  await expect(totals(page)).toContainText(euro(order.totalCents));
  await expect(page.getByRole("main")).toContainText(dish);
});

/* Códigos feitos com o site antigo. O primeiro tem todos os tipos de item e os dois formatos de poke. */
const LEGACY = { all: "BF-W2644-5S1M-S2L-2P1B1A1L-K1B1I1.2.3.4.5.6.7-3D1-Z1-KSA123-E2-7", repeated: "BF-W2648-S1M-E1-8", invalid: "BF-W2648-S1M-E1-9" };

test("5. os links antigos não mudam com o catálogo", async ({ page }) => {
  const read = async (code: string) => {
    await page.goto(`/pedido.html?c=${encodeURIComponent(code)}`);
    await expect(page.getByText("A abrir o pedido…")).toBeHidden();
    return page.getByRole("main").innerText();
  };
  const readAll = async () => ({ all: await read(LEGACY.all), repeated: await read(LEGACY.repeated), invalid: await read(LEGACY.invalid) });
  const before = await readAll();
  for (const text of ["14 itens", "Marmita 1 (semana 2026-44)", "Marmita P1+B1+A1", "Poke de Salmão", "Pudim de Chia", "Caldo verde"]) expect(before.all).toContain(text);
  expect(before.repeated).toContain("O menu desta semana foi atualizado");
  expect(before.invalid).toContain("Não foi possível ler este pedido");

  const tables = [["ingredients", "name"], ["poke_options", "name"], ["products", "name"], ["zones", "name"], ["weekly_menu_items", "name"]];
  const change = async (undo: boolean) => {
    for (const [table, column] of tables) await query(`update ${table} set ${column} = ${undo ? `left(${column}, -7)` : `${column} || ' mudado'`}, position = -position`);
    await query(`update price_tiers set price_cents = price_cents ${undo ? "-" : "+"} 500`);
  };
  await change(false);
  try {
    expect(await readAll()).toEqual(before);
  } finally {
    await change(true);
  }
});
