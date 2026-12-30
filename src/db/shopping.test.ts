/* Precisa de uma base de dados local com `npm run db:setup`. Corre numa transação que se desfaz. */
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { isLocalDatabase } from "./local.ts";
import * as t from "./schema.ts";

const options = { skip: !isLocalDatabase() && "sem base de dados local" };
const { db } = options.skip ? { db: null! } : await import("./index.ts");
const { addShopping, clearShopping, editShopping, readShopping, removeShopping, setShoppingDone } = await import("./shopping.ts");
after(() => db?.$client.end());

test("duas pessoas na mesma lista", options, async () => {
  const rollback = new Error();
  await db.transaction(async (tx) => {
    await tx.delete(t.shoppingItems);
    const [ana, rui] = await tx.insert(t.users).values(["Ana", "Rui"].map((name) => ({ name, email: `${name.toLowerCase()}@compras.exemplo.pt`, passwordHash: "x" }))).returning();
    const read = async () => (await readShopping(tx)).items.map((i) => [i.text, i.doneBy]);
    await addShopping(tx, ["Frango", "Arroz", "Leite"], null);
    assert.deepEqual(await read(), [["Frango", null], ["Arroz", null], ["Leite", null]]);
    const [chicken, rice, milk] = (await readShopping(tx)).items.map((i) => i.id);

    await setShoppingDone(tx, rice, true, ana.id);
    await setShoppingDone(tx, rice, true, rui.id); // já riscado: fica a Ana
    await setShoppingDone(tx, chicken, true, rui.id);
    await setShoppingDone(tx, chicken, false, ana.id); // reposto antes de alguém limpar
    await clearShopping(tx, [rice, chicken]);
    assert.deepEqual(await read(), [["Frango", null], ["Leite", null]]);
    assert.deepEqual((await readShopping(tx)).used, ["Frango", "Arroz", "Leite"]);

    await setShoppingDone(tx, rice, false, rui.id); // limpo por outra pessoa: volta à lista
    assert.deepEqual(await read(), [["Frango", null], ["Arroz", null], ["Leite", null]]);

    const item = (text: string, deliveryDate: string | null = null) => ({ text, deliveryDate });
    assert.equal(await editShopping(tx, milk, item("Leite 6 L"), item("Leite")), true);
    assert.equal(await editShopping(tx, milk, item("Leite 2 L"), item("Leite")), false);

    // O dia muda-se e anula-se como o texto, e quem tinha o dia antigo à frente não grava por cima.
    const day = async () => (await readShopping(tx)).items.find((i) => i.id === milk)!.deliveryDate;
    assert.equal(await day(), null);
    assert.equal(await editShopping(tx, milk, item("Leite 6 L", "2027-01-04"), item("Leite 6 L")), true);
    assert.equal(await day(), "2027-01-04");
    assert.equal(await editShopping(tx, milk, item("Leite 6 L", "2027-01-06"), item("Leite 6 L")), false);
    assert.equal(await editShopping(tx, milk, item("Leite 6 L"), item("Leite 6 L", "2027-01-04")), true);
    assert.equal(await day(), null);
    await addShopping(tx, ["Ovos"], "2027-01-06");
    const [eggs] = (await readShopping(tx)).items;
    assert.deepEqual([eggs.text, eggs.deliveryDate], ["Ovos", "2027-01-06"]);
    await removeShopping(tx, eggs.id);
    await removeShopping(tx, milk);
    await removeShopping(tx, milk);
    await setShoppingDone(tx, milk, true, ana.id);
    assert.equal((await read()).length, 2);
    throw rollback;
  }).catch((error) => { if (error !== rollback) throw error; });
});
