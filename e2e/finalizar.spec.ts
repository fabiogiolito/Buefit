import { expect, test } from "@playwright/test";
import { customerCodeHash, randomCustomerCode } from "../src/db/codes.ts";
import { addDessert, cents, confirmOrder, euro, freeDays, newIp, newPhone, openDays, paymentOptions, query, totals, withoutWhatsApp } from "./helpers.ts";

test.beforeAll(freeDays);

test("14. encomendar com código, outra morada e um método", async ({ page }) => {
  const code = randomCustomerCode();
  const phone = `+351${newPhone()}`;
  const [{ id }] = await query<{ id: number }>("insert into customers (phone, name, access_code_hash, access_code_at) values ($1, 'Joana Moradas', $2, now()) returning id", [phone, customerCodeHash(code)]);
  const zones = await query<{ id: number; name: string; fee: number }>("select id, name, fee_cents as fee from zones where active order by position, id limit 3");
  await query("insert into customer_addresses (customer_id, address, zone_id, is_default) values ($1, 'Rua da Casa 1', $2, true), ($1, 'Rua do Trabalho 2', $3, false)", [id, zones[0].id, zones[1].id]);
  await withoutWhatsApp(page);
  await newIp(page);
  await addDessert(page);
  await page.goto("/encomendar/finalizar");

  // O que estava escrito é substituído pelo da ficha; as notas ficam. Enter no código não envia o pedido.
  await page.getByLabel("Nome", { exact: true }).fill("Outro Nome");
  await page.getByLabel("Morada").fill("Outra Rua");
  await page.getByLabel("Notas (opcional)").fill("Tocar duas vezes");
  await page.getByLabel("Código de cliente (opcional)").fill(code);
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-identified]")).toBeFocused();
  await expect(page.getByLabel("Código de cliente (opcional)")).toHaveCount(0);
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Joana Moradas");
  await expect(page.getByLabel("Notas (opcional)")).toHaveValue("Tocar duas vezes");

  // Mudar de morada muda a zona e a taxa.
  const address = (text: string) => page.locator("label").filter({ hasText: text });
  await expect(address("Rua da Casa 1").getByRole("radio")).toBeChecked();
  const before = cents(await totals(page).innerText());
  await address("Rua do Trabalho 2").click();
  await expect(totals(page)).toContainText(euro(before - zones[0].fee + zones[1].fee));

  // Criar, tornar padrão e remover gravam logo.
  await page.getByRole("button", { name: "Nova morada" }).click();
  const editor = page.getByRole("group", { name: "Nova morada" });
  await editor.getByLabel("Morada", { exact: true }).fill("Rua da Praia 3");
  await editor.getByLabel("Zona de entrega").selectOption(String(zones[2].id));
  await editor.getByRole("button", { name: "Gravar morada" }).click();
  await expect(address("Rua da Praia 3").getByRole("radio")).toBeChecked();
  await expect(totals(page)).toContainText(euro(before - zones[0].fee + zones[2].fee));
  await page.getByRole("button", { name: "Tornar padrão: Rua do Trabalho 2" }).click();
  await expect(address("Rua do Trabalho 2")).toContainText("Padrão");
  await page.getByRole("button", { name: "Remover: Rua do Trabalho 2" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remover" }).click();
  await expect(address("Rua do Trabalho 2")).toHaveCount(0);
  expect(await query("select address, is_default from customer_addresses where customer_id = $1 order by created_at", [id])).toEqual([{ address: "Rua da Casa 1", is_default: true }, { address: "Rua da Praia 3", is_default: false }]);

  // O método é obrigatório, e quem não tem saldo não pode escolher créditos.
  await openDays(page).first().click();
  await page.getByRole("button", { name: "Confirmar pedido" }).click();
  await expect(page.getByText("Escolhe como queres pagar.")).toBeVisible();
  const method = paymentOptions(page).nth(1);
  const name = await method.innerText();
  await method.click();
  const order = await confirmOrder(page);
  const [saved] = await query<{ address: string; notes: string; zone: number; method: string; status: string }>("select o.address, o.notes, o.zone_id as zone, m.name as method, o.payment_status as status from orders o join payment_methods m on m.id = o.payment_method_id where o.id = $1", [order.id]);
  expect(saved).toEqual({ address: "Rua da Praia 3", notes: "Tocar duas vezes", zone: zones[2].id, method: name, status: "por_combinar" });
  await expect(page.getByRole("main")).toContainText(name);
  expect(decodeURIComponent((await page.getByRole("link", { name: "Enviar no WhatsApp" }).getAttribute("href"))!)).toContain(`Pagamento: ${name}`);
});
