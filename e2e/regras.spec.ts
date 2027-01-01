import { globSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { customerCodeHash, randomCustomerCode } from "../src/db/codes.ts";
import { formatDate, isoWeek } from "../src/lib/dates.ts";
import { addDessert, cents, confirmOrder, euro, freeDays, fillCheckout, login, newIp, newPhone, openDays, orderByToken, placeOrder, query, totals, zoneField } from "./helpers.ts";

test.beforeAll(freeDays);

test("6. um dia cheio fecha na loja", async ({ page, browser }) => {
  const first = await placeOrder(page, "Capacidade Um");
  const day = first.deliveryDate;
  const [{ booked }] = await query<{ booked: number }>("select count(*)::int as booked from orders where delivery_date = $1 and status <> 'cancelado'", [day]);

  const team = await browser.newPage();
  await login(team);
  const { year, week } = isoWeek(day);
  await team.goto(`/admin/agenda?semana=${year}-${String(week).padStart(2, "0")}`);
  await team.getByRole("button", { name: `Opções de ${formatDate(day)}` }).click();
  await team.getByText("Mudar a capacidade").filter({ visible: true }).click();
  await team.getByLabel("Encomendas nesse dia").fill(String(booked + 1));
  await team.getByRole("button", { name: "Gravar" }).click();
  await expect(team.getByText(`${booked + 1} encomendas`).first()).toBeVisible();
  await team.close();

  // Um segundo cliente com a página aberta antes de o dia encher: o servidor recusa.
  const late = await (await browser.newContext()).newPage();
  await newIp(late);
  await addDessert(late);
  await late.goto("/encomendar/finalizar");
  await fillCheckout(late, { name: "Chegou Tarde", phone: newPhone() });

  expect((await placeOrder(page, "Capacidade Dois")).deliveryDate).toBe(day);

  await late.getByRole("button", { name: "Confirmar pedido" }).click();
  await expect(late.getByText("Esse dia acabou de ficar cheio. Escolhe outro.").first()).toBeVisible();
  await expect(late.locator(`[data-date="${day}"]`)).toHaveCount(0);
  await openDays(late).first().click();
  expect((await confirmOrder(late)).deliveryDate > day).toBe(true);
  await late.context().close();
  expect(await query("select 1 from orders where delivery_date = $1 and status <> 'cancelado'", [day])).toHaveLength(booked + 1);
});

test("7. sem sessão, o admin não devolve dados", async ({ page, playwright }) => {
  const phone = newPhone();
  const order = await placeOrder(page, "Segredo Bem Guardado", phone);
  const [{ customer, week }] = await query<{ customer: number; week: string }>("select customer_id as customer, (select year || '-' || lpad(week::text, 2, '0') from weekly_menus limit 1) as week from orders where id = $1", [order.id]);
  const paths = globSync("src/app/admin/**/{page.tsx,route.ts}").map((file) => file.replace("src/app", "").replace(/\/(page\.tsx|route\.ts)$/, "").replace("/(painel)", "")
    .replace("/agenda/[dia]", `/agenda/${order.deliveryDate}`).replace("/pedidos/[id]", `/pedidos/${order.id}`).replace("/clientes/[id]", `/clientes/${customer}`).replace("[semana]", week));
  expect(paths.length).toBeGreaterThan(20);
  const urls = paths.flatMap((path) => (path.endsWith("[tipo]") ? ["pedidos", "itens", "totais", "creditos"].map((kind) => `${path.replace("[tipo]", kind)}?de=${order.deliveryDate}&ate=${order.deliveryDate}`) : [path]));
  expect(urls.join()).not.toContain("[");

  const visitor = await playwright.request.newContext({ baseURL: process.env.E2E_URL });
  for (const url of urls) {
    const response = await visitor.get(url, { maxRedirects: 0 });
    const body = await response.text();
    for (const secret of ["Segredo Bem Guardado", phone, order.reference, "Rua das Flores"]) expect(body, url).not.toContain(secret);
    if (url.includes("/exportar/")) expect(response.status(), url).toBeGreaterThanOrEqual(300);
    // Com a página enviada aos poucos, o redirecionamento pode vir dentro dela.
    if (!url.endsWith("/entrar")) expect(response.status() >= 300 || body.includes("/admin/entrar"), url).toBe(true);
  }
  await visitor.dispose();
  await page.goto(`/admin/pedidos/${order.id}`);
  await expect(page).toHaveURL(/\/admin\/entrar/);
});

test("8. o desconto do cliente entra ao usar o código, já a finalizar", async ({ page }) => {
  const code = randomCustomerCode();
  const phone = newPhone();
  await query("insert into customers (phone, name, access_code_hash, access_code_at, discount_percent) values ($1, 'Rita Desconto', $2, now(), 10)", [`+351${phone}`, customerCodeHash(code)]);
  await newIp(page);
  await addDessert(page);
  await page.goto("/encomendar/finalizar");
  await fillCheckout(page, { name: "Rita Desconto", phone });
  const before = cents(await totals(page).locator("div").last().innerText());
  const [{ fee }] = await query<{ fee: number }>("select fee_cents as fee from zones where name = $1", [(await zoneField(page).locator("option:checked").innerText()).split(" — ")[0]]);

  await page.getByLabel("Código de cliente").fill(code);
  await page.getByRole("button", { name: "Usar código" }).click();
  const after = fee + (before - fee) - Math.round((before - fee) * 0.1);
  await expect(page.getByText("Tens 10% de desconto.").last()).toBeVisible();
  await expect(page.getByText(`O total passou de ${euro(before)} para ${euro(after)}.`)).toBeVisible();
  const order = await confirmOrder(page);
  expect(order.totalCents).toBe(after);
});

test("9. três códigos errados bloqueiam, mas dá para encomendar sem entrar", async ({ page }) => {
  await newIp(page);
  await addDessert(page);
  await page.goto("/encomendar/finalizar");
  for (let i = 0; i < 3; i++) {
    await page.getByLabel("Código de cliente").fill(randomCustomerCode());
    await page.getByRole("button", { name: "Usar código" }).click();
    await expect(page.getByText("Este código não está certo.")).toBeVisible();
  }
  await expect(page.getByText(/Podes tentar outra vez daqui a/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Usar código" })).toBeDisabled();
  await fillCheckout(page, { name: "Sem Código", phone: newPhone() });
  expect((await confirmOrder(page)).status).toBe("criado");
});

test("10. confirmar para outro dia, com a mensagem e a cozinha desse dia", async ({ page }) => {
  const order = await placeOrder(page, "Muda de Dia");
  await login(page);
  await page.goto(`/admin/pedidos/${order.id}`);
  await page.getByRole("main").getByRole("button", { name: /^Confirmar/ }).click();
  const dialog = page.getByRole("dialog", { name: /Confirmar|confirmado/ });
  const days = dialog.getByRole("radio");
  await expect(days.first()).toBeVisible();
  const chosen = await days.evaluateAll((all) => all.findIndex((radio) => (radio as HTMLInputElement).checked));
  await dialog.locator("label").filter({ has: page.getByRole("radio") }).nth(chosen === 0 ? 1 : 0).click();
  await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(dialog).toContainText("Pedido confirmado para");
  const moved = await orderByToken(order.token);
  expect(moved.deliveryDate).not.toBe(order.deliveryDate);
  await expect(dialog).toContainText(`Pedido confirmado para ${formatDate(moved.deliveryDate)}`);
  await expect(dialog).toContainText(`Entregamos ${formatDate(moved.deliveryDate)}`);
  await page.goto(`/admin/cozinha?dia=${moved.deliveryDate}`);
  await expect(page.locator(".cozinha-date")).toContainText(formatDate(moved.deliveryDate));
  await expect(page.getByRole("heading", { name: "Sobremesas" })).toBeVisible();
});

test("11. o aviso de pedido confirmado sai uma vez, e anular a tempo não o envia", async ({ page }) => {
  test.setTimeout(100_000);
  const notices = (id: number) => query<{ status: string; attempts: number }>("select status, attempts from order_notices where order_id = $1", [id]);
  const turn = async (on: boolean) => {
    await page.goto("/admin/loja");
    await page.locator("label").filter({ hasText: "Pedido confirmado" }).click();
    await page.getByRole("button", { name: "Gravar avisos automáticos" }).click();
    await expect.poll(async () => (await query("select 1 from settings where key = 'notices' and (value->>'confirmed')::boolean = $1", [on])).length).toBe(1);
  };
  await login(page);
  await turn(true); // sem as chaves da Meta, o envio fica "simulado"
  try {
    const [kept, undone] = [await placeOrder(page, "Aviso Sim"), await placeOrder(page, "Aviso Não")];
    for (const { id } of [kept, undone]) {
      await page.goto(`/admin/pedidos/${id}`);
      await page.getByRole("main").getByRole("button", { name: /^Confirmar/ }).click();
      const dialog = page.getByRole("dialog", { name: /Confirmar|confirmado/ });
      await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
      await expect(dialog).toContainText("Pedido confirmado para");
      expect(await notices(id)).toEqual([{ status: "por_enviar", attempts: 0 }]);
      if (id === undone.id) {
        await dialog.getByRole("button", { name: "Anular" }).click();
        await expect.poll(async () => (await orderByToken(undone.token)).status).toBe("criado");
      } else await dialog.getByRole("button", { name: "Fechar" }).click();
    }
    await expect.poll(() => notices(kept.id), { timeout: 45_000, intervals: [2000] }).toEqual([{ status: "simulado", attempts: 1 }]);
    await page.waitForTimeout(3000); // o do segundo pedido venceu logo a seguir
    await page.goto("/admin/pedidos"); // abrir os pedidos envia o que ficou para trás
    await page.waitForTimeout(1000);
    expect(await notices(kept.id)).toEqual([{ status: "simulado", attempts: 1 }]);
    expect((await notices(undone.id)).every(({ status, attempts }) => status === "por_enviar" && attempts === 0)).toBe(true);
  } finally {
    await turn(false);
  }
});

test("12. um separador antigo é avisado de que há uma versão nova", async ({ page }) => {
  await login(page);
  await page.goto("/admin/pedidos");
  const text = page.getByText("Há uma versão nova. Recarrega a página.");
  const focus = () => expect(async () => { // repete até a página estar pronta para ouvir
    const checked = page.waitForResponse("**/api/versao", { timeout: 1000 });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await checked;
  }).toPass();
  await focus();
  await expect(text).toBeHidden();
  await page.route("**/api/versao", (route) => route.fulfill({ body: "dpl_seguinte" }));
  await focus();
  await expect(text).toBeVisible();
  await page.unroute("**/api/versao");
  await page.getByRole("button", { name: "Recarregar" }).click();
  await expect(text).toBeHidden();
});

test("13. as restrições desativam os ingredientes incompatíveis", async ({ page }) => {
  await page.goto("/encomendar#build");
  const build = page.getByRole("tabpanel", { name: "Monta a tua" });
  const couscous = build.getByRole("radio", { name: /Cuscuz Simples/ });
  await expect(couscous).toBeEnabled();
  await build.getByRole("button", { name: "Restrições alimentares" }).click();
  await page.getByRole("dialog").getByText("Sem glúten").click();
  await expect(couscous).toBeDisabled();
});

test("15. um pedido abre em leitura, e só se edita depois de Editar pedido", async ({ page }) => {
  const order = await placeOrder(page, "Ver Primeiro");
  await login(page);
  await page.goto(`/admin/pedidos/${order.id}`);
  const main = page.getByRole("main");
  const fields = main.locator("input, select, textarea, [role=switch], [role=radio]").filter({ visible: true });
  const edit = main.getByRole("button", { name: "Editar pedido" });
  const address = main.getByLabel("Morada", { exact: true });
  const cancel = main.getByRole("button", { name: "Cancelar", exact: true });
  const saved = async () => (await query<{ address: string }>("select address from orders where id = $1", [order.id]))[0].address;
  const steps = main.getByRole("region", { name: "Etapas do pedido" });

  await expect(steps.getByRole("listitem")).toHaveCount(4);
  await expect(steps.locator("[aria-current=step]")).toContainText("Criado");
  await expect(main).toContainText("Rua das Flores 12");
  await expect(fields).toHaveCount(0);
  await expect(main.getByRole("button", { name: /^Confirmar/ })).toHaveCount(1);
  await expect(main.getByRole("button", { name: /^Cancelar pedido/ })).toHaveCount(1);

  // Sem alterações, cancelar não pergunta nada, e o foco volta ao botão.
  await edit.click();
  await expect(main.getByRole("heading", { name: "Editar o pedido" })).toBeFocused();
  await cancel.click();
  await expect(edit).toBeFocused();
  await expect(fields).toHaveCount(0);

  // Com alterações, pergunta.
  await edit.click();
  await address.fill("Rua Nova 1");
  await cancel.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Continuar a editar" }).click();
  await expect(address).toHaveValue("Rua Nova 1");
  await cancel.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Descartar" }).click();
  await expect(edit).toBeFocused();
  await expect(main).toContainText("Rua das Flores 12");

  // Mudar o estado a meio não perde o que está escrito nem dá conflito.
  await edit.click();
  await address.fill("Rua Nova 2");
  await main.getByRole("button", { name: /^Confirmar/ }).click();
  const dialog = page.getByRole("dialog", { name: /Confirmar|confirmado/ });
  await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
  await dialog.getByRole("button", { name: "Fechar" }).click();
  await expect(steps.locator("[aria-current=step]")).toContainText("Confirmado");
  await expect(address).toHaveValue("Rua Nova 2");
  await main.getByRole("button", { name: "Gravar alterações" }).click();
  await expect(edit).toBeFocused();
  await expect(main).toContainText("Rua Nova 2");
  await expect(fields).toHaveCount(0);
  expect(await saved()).toBe("Rua Nova 2");

  // Outra pessoa grava a meio: avisa, não grava por cima, e a leitura mostra o que ela pôs.
  await edit.click();
  await address.fill("Rua Nova 3");
  await query("update orders set address = 'Rua da Outra Pessoa', updated_at = now() where id = $1", [order.id]);
  await main.getByRole("button", { name: "Gravar alterações" }).click();
  await expect(main.getByText("Este pedido mudou entretanto")).toBeVisible();
  await expect(address).toHaveValue("Rua Nova 3");
  await cancel.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Descartar" }).click();
  await expect(main).toContainText("Rua da Outra Pessoa");
  expect(await saved()).toBe("Rua da Outra Pessoa");
});

test("16. cancelar: um criado sem perguntar, um confirmado só depois de confirmar, e repor devolve-o", async ({ page }) => {
  const order = await placeOrder(page, "Cancela e Repõe");
  await login(page);
  await page.goto(`/admin/pedidos/${order.id}`);
  const main = page.getByRole("main");
  const status = () => expect.poll(async () => (await orderByToken(order.token)).status);
  const cancel = async () => {
    await main.getByRole("button", { name: /^Mudar estado de/ }).click();
    await page.getByText("Cancelar pedido").filter({ visible: true }).click();
  };

  await main.getByRole("button", { name: /^Cancelar pedido/ }).click();
  await status().toBe("cancelado");
  await page.goto(`/pedido/${order.token}`);
  await expect(page.getByText("Este pedido foi cancelado")).toBeVisible();
  await page.goto(`/admin/pedidos/${order.id}`);
  await main.getByRole("button", { name: /^Repor/ }).click();
  await status().toBe("criado");

  await main.getByRole("button", { name: /^Confirmar/ }).press("Enter");
  const dialog = page.getByRole("dialog", { name: /Confirmar|confirmado/ });
  await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
  await dialog.getByRole("button", { name: "Fechar" }).click();
  await cancel();
  await page.getByRole("alertdialog").getByRole("button", { name: "Voltar" }).click();
  await status().toBe("confirmado");
  await cancel();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar pedido" }).click();
  await status().toBe("cancelado");
  await main.getByRole("button", { name: /^Repor/ }).click();
  await status().toBe("confirmado");
});
