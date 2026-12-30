import assert from "node:assert/strict";
import test from "node:test";
import { publicUrl } from "./visits.ts";

test("visitas: nada de privado vai para as estatísticas", () => {
  const at = (path: string) => publicUrl(`https://buefit.com${path}`);
  assert.equal(at("/admin"), null);
  assert.equal(at("/admin/pedidos/12?q=ana"), null);
  assert.equal(at("/pedido/AbCdEfGhIjKlMnOpQrStUv?novo=1"), "https://buefit.com/pedido/[token]");
  assert.equal(at("/pedido.html?c=BF-1234"), "https://buefit.com/pedido.html");
  assert.equal(at("/login#AAAA-BBBB"), "https://buefit.com/login");
  assert.equal(at("/encomendar?x=1#poke"), "https://buefit.com/encomendar");
  assert.equal(at("/"), "https://buefit.com/");
});
