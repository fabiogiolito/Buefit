import assert from "node:assert/strict";
import test from "node:test";
import { catalogFields, catalogHref, parseCatalogFilters } from "../app/admin/(painel)/catalogo/query.ts";
import { customerFields, customersHref } from "../app/admin/(painel)/clientes/query.ts";
import { menuHref, parseMenuFilters } from "../app/admin/(painel)/menu/query.ts";
import { listHref, noOrderFilters, orderFields } from "../app/admin/(painel)/pedidos/query.ts";
import { parseCustomerFilters } from "../db/customers.ts";
import { parseFilters } from "../db/orders.ts";
import { needsReview } from "./catalog.ts";
import { describeFilters, hasFilters, type FilterField } from "./filters.ts";

const params = (query: string) => Object.fromEntries(new URLSearchParams(query));
const zone = (value: string | null): FilterField => ({ key: "zona", label: "Zona", icon: "mapPin", value, options: [{ value: "2", label: "Centro" }] });
const credits: FilterField = { key: "creditos", label: "Com créditos", icon: "coins", value: "sim" };
const dates: FilterField = { key: "entrega", label: "Entrega", icon: "calendarDays", value: "2026-10-02/", text: "desde 2 de outubro" };

test("filtros: a frase do que se procurou", () => {
  assert.equal(describeFilters("ana", [zone(null)]), "Procuraste “ana”.");
  assert.equal(describeFilters("", [zone("2")]), "Filtros: zona Centro.");
  assert.equal(describeFilters("", [credits]), "Filtros: com créditos.");
  assert.equal(describeFilters("ana", [dates, zone("2"), credits]), "Procuraste “ana” com Entrega: desde 2 de outubro, Zona: Centro e com créditos.");
  assert.equal(describeFilters("", [zone("99")]), "Filtros: zona desconhecida.");
  assert.deepEqual([hasFilters("", [zone(null)]), hasFilters("a", []), hasFilters("", [zone("2")])], [false, true, true]);
});

test("pedidos: ida e volta do endereço, com links antigos", () => {
  for (const query of ["", "?vista=anteriores&estado=confirmado&zona=2", "?de=2026-10-01&ate=2026-10-31&aviso=por-confirmar", "?vista=cancelados&q=ana&pagamento=pago"])
    assert.equal(listHref(parseFilters(params(query))), `/admin/pedidos${query}`);
  assert.equal(listHref(parseFilters(params("estado=nada&zona=x&de=ontem&aviso=1"))), "/admin/pedidos");
  assert.equal(listHref(parseFilters(params("vista=anteriores&q=ana&zona=2&ate=2026-10-31&pagina=3")), noOrderFilters), "/admin/pedidos?vista=anteriores");
  const shown = (query: string) => orderFields(parseFilters(params(query)), []).filter((f) => f.value !== null).map((f) => [f.key, f.text ?? f.value]);
  assert.deepEqual(shown("de=2026-10-01&ate=2026-10-15&zona=9"), [["zona", "9"], ["entrega", "1 a 15 de outubro"]]);
  assert.deepEqual(shown("ate=2026-10-15"), [["entrega", "até 15 de outubro"]]);
  assert.deepEqual(shown("vista=cancelados&estado=confirmado"), []); // a consulta também o ignora
  assert.deepEqual(shown("vista=cancelados&estado=confirmado&q=ana"), [["estado", "confirmado"]]);
});

test("pedidos em kanban: ida e volta do endereço, e Limpar mantém a vista e a entrega", () => {
  for (const query of ["?modo=kanban", "?modo=kanban&dia=todos&zona=2", "?modo=kanban&dia=2027-01-04&q=ana&pagamento=pago"])
    assert.equal(listHref(parseFilters(params(query))), `/admin/pedidos${query}`);
  const board = parseFilters(params("modo=kanban&dia=todos&q=ana&zona=2&estado=criado&aviso=por-fechar&vista=anteriores"));
  assert.equal(listHref(board, noOrderFilters), "/admin/pedidos?modo=kanban&dia=todos");
  assert.deepEqual(orderFields(board, []).map((f) => f.key), ["pagamento", "zona"]);
  assert.equal(listHref(parseFilters(params("modo=kanban&dia=ontem"))), "/admin/pedidos?modo=kanban");
  assert.equal(listHref(parseFilters(params("dia=todos"))), "/admin/pedidos");
});

test("clientes: ida e volta do endereço, com links antigos", () => {
  for (const query of ["", "?ordem=valor&sentido=asc&filtro=inativos", "?filtro=creditos", "?filtro=inativos&creditos=sim&zona=2", "?q=ana&filtro=creditos&zona=2", "?desconto=sim", "?filtro=inativos&creditos=sim&desconto=sim&zona=2"])
    assert.equal(customersHref(parseCustomerFilters(params(query))), `/admin/clientes${query}`);
  const old = parseCustomerFilters(params("filtro=inativos&ordem=valor&sentido=asc"));
  assert.deepEqual([old.only, old.sort, old.ascending, old.credits], ["inativos", "valor", true, false]);
  assert.deepEqual(customerFields(parseCustomerFilters(params("filtro=creditos&zona=-1")), []).map((f) => f.value), [null, "sim", null]);
  assert.deepEqual(customerFields(parseCustomerFilters(params("desconto=sim")), []).map((f) => f.value), [null, null, "sim"]);
});

test("menus e catálogo: ida e volta do endereço, sem apagar o que não é deles", () => {
  for (const query of ["", "?q=bai%C3%A3o&estado=no-site", "?outro=1&estado=em-entrega"])
    assert.equal(menuHref(query, parseMenuFilters(new URLSearchParams(query))), `/admin/menu${query}`);
  assert.equal(parseMenuFilters(new URLSearchParams("estado=publicado")).state, null);
  for (const query of ["", "?separador=pokes&lista=poke-base&q=arroz&estado=arquivado&alergeneos=por-confirmar", "?outro=1&separador=categorias"])
    assert.equal(catalogHref(query, parseCatalogFilters(new URLSearchParams(query))), `/admin/catalogo${query}`);
  assert.deepEqual(catalogFields(parseCatalogFilters(new URLSearchParams("estado=uso&alergeneos=sim"))).map((f) => f.value), [null, null]);
});

test("alergéneos por confirmar: por classificar ou com dietas por rever", () => {
  const diets = [{ key: "gluten", archived: false }, { key: "antiga", archived: true }];
  assert.equal(needsReview({ violates: null, unreviewed: [] }, diets), true);
  assert.equal(needsReview({ violates: [], unreviewed: ["gluten"] }, diets), true);
  assert.equal(needsReview({ violates: [], unreviewed: ["antiga"] }, diets), false);
  assert.equal(needsReview({ violates: ["gluten"], unreviewed: [] }, diets), false);
});
