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
    await addShopping(tx, ["Frango", "Arroz", "Leite"]);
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

    assert.equal(await editShopping(tx, milk, "Leite 6 L", "Leite"), true);
    assert.equal(await editShopping(tx, milk, "Leite 2 L", "Leite"), false);
    await removeShopping(tx, milk);
    await removeShopping(tx, milk);
    await setShoppingDone(tx, milk, true, ana.id);
    assert.equal((await read()).length, 2);
    throw rollback;
  }).catch((error) => { if (error !== rollback) throw error; });
});
