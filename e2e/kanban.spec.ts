import { expect, test, type Page } from "@playwright/test";
import { freeDays, login, orderByToken, placeOrder, query, type Order } from "./helpers.ts";

test.beforeAll(freeDays);

const column = (page: Page, status: string) => page.locator(`[data-board-column="${status}"]`);
const card = (page: Page, status: string, order: Order) => column(page, status).locator(`[data-order="${order.id}"]`);

test("17. kanban: arrastar, mover pelo menu e mover todos, com anular", async ({ page }, { project }) => {
  const orders = [await placeOrder(page, "Kanban Um"), await placeOrder(page, "Kanban Dois"), await placeOrder(page, "Kanban Três")];
  const [first, second, third] = orders;
  expect(new Set(orders.map((o) => o.deliveryDate)).size).toBe(1);
  await query("update orders set use_credits = true where id = $1", [third.id]);
  const statuses = () => expect.poll(async () => (await Promise.all(orders.map((o) => orderByToken(o.token)))).map((o) => o.status));

  await login(page);
  await page.goto("/admin/pedidos");
  await page.getByRole("radio", { name: "Kanban" }).click();
  await expect(page).toHaveURL(/\?modo=kanban$/);
  await page.getByLabel("Entrega", { exact: true }).selectOption(first.deliveryDate);
  await expect(page).toHaveURL(new RegExp(`modo=kanban&dia=${first.deliveryDate}$`));
  await page.reload();
  for (const order of orders) await expect(card(page, "criado", order)).toBeVisible();

  // Nem a página nem a área principal deslizam para o lado: só o kanban.
  const overflow = await page.evaluate(() => [document.documentElement, document.querySelector("main")!].map((el) => el.scrollWidth - el.clientWidth));
  expect(overflow).toEqual([0, 0]);

  if (project.name === "1280") {
    await card(page, "criado", first).dragTo(column(page, "confirmado"));
    const dialog = page.getByRole("dialog", { name: /^Confirmar/ });
    await dialog.getByRole("button", { name: "Voltar" }).click();
    await expect(dialog).toBeHidden();
    await expect(card(page, "criado", first)).toBeVisible();
    await statuses().toEqual(["criado", "criado", "criado"]);
  }

  // Pelo menu, só com o teclado: o foco segue o cartão para a coluna nova.
  await card(page, "criado", first).getByRole("button", { name: /^Mudar estado de/ }).press("Enter");
  await page.getByRole("menuitem", { name: "Mudar para entregue" }).press("Enter");
  await expect(card(page, "entregue", first)).toBeVisible();
  await statuses().toEqual(["entregue", "criado", "criado"]);
  await expect(card(page, "entregue", first).getByRole("link")).toBeFocused();
  await page.getByRole("button", { name: "Anular" }).click();
  await expect(card(page, "criado", first)).toBeVisible();
  await statuses().toEqual(["criado", "criado", "criado"]);

  await column(page, "criado").getByRole("button", { name: /^Mover todos/ }).click();
  await page.getByRole("menuitem", { name: "Mover para confirmado" }).click();
  const window = page.getByRole("dialog", { name: "Mover todos para Confirmado" });
  await expect(window).toContainText("Ficam em Criado (1)");
  await expect(window.getByRole("listitem")).toContainText(`#${third.reference} Kanban Três`);
  await statuses().toEqual(["criado", "criado", "criado"]); // verificar não grava
  await window.getByRole("button", { name: "Mover 2 pedidos" }).click();
  await expect(page.getByText("2 pedidos em Confirmado")).toBeVisible();
  await expect(card(page, "confirmado", second)).toBeVisible();
  await statuses().toEqual(["confirmado", "confirmado", "criado"]);
  await page.getByRole("button", { name: "Anular" }).click();
  await expect(page.getByText("2 pedidos de volta a Criado")).toBeVisible();
  await statuses().toEqual(["criado", "criado", "criado"]);
  await expect(card(page, "criado", second)).toBeVisible();
});
