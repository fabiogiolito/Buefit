import assert from "node:assert/strict";
import test from "node:test";
import { isListed, itemLines, suggestItems } from "./shopping.ts";

test("um item por linha, sem linhas vazias", () => {
  assert.deepEqual(itemLines(" Frango  5 kg\r\n\n\tArroz \n"), ["Frango 5 kg", "Arroz"]);
});

test("sugere o que já se usou, sem ligar a acentos nem repetir o que está por comprar", () => {
  const used = ["Açúcar 1 kg", "Frango 5 kg", "Peito de frango", "Limão"];
  assert.deepEqual(suggestItems("acucar", used, []), ["Açúcar 1 kg"]);
  assert.deepEqual(suggestItems("FRANGO", used, ["frango 5 kg"]), ["Peito de frango"]);
  assert.deepEqual(suggestItems("kg fra", used, []), ["Frango 5 kg"]);
  assert.deepEqual(suggestItems("  ", used, []), []);
  assert.deepEqual(suggestItems("limão\nfrango", used, []), []);
});

test("na lista: igual ao nome ou começado por ele", () => {
  const texts = ["arroz 5 kg", "Brócolos", "Pão, 3 unidades"];
  assert.deepEqual(["Arroz", "brocolos", "Pão", "Arr", "Frango"].map((name) => isListed(name, texts)), [true, true, true, false, false]);
});
