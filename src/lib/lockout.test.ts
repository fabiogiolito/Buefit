import assert from "node:assert/strict";
import test from "node:test";
import { ipGroup, lockSeconds, waitText } from "./lockout.ts";
import { greeting, templateError } from "./messages.ts";

test("espera depois de cada erro, e como se diz", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 50].map((n) => lockSeconds(n) / 60), [0, 0, 1, 5, 15, 30, 60, 120, 240, 480, 960, 1440, 1440]);
  assert.deepEqual([1, 59, 60, 61, 300, 3600, 3601, 86400].map(waitText), ["1 segundo", "59 segundos", "1 minuto", "2 minutos", "5 minutos", "1 hora", "2 horas", "24 horas"]);
});

test("em IPv6 conta a rede /64; em IPv4 o endereço", () => {
  assert.equal(ipGroup("203.0.113.7"), "203.0.113.7");
  assert.equal(ipGroup("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(ipGroup("local"), "local");
  const net = "2001:db8:0:12::/64";
  for (const ip of ["2001:db8:0:12:1:2:3:4", "2001:0DB8:0000:0012::9", "2001:db8:0:12::"]) assert.equal(ipGroup(ip), net);
  assert.notEqual(ipGroup("2001:db8:0:13::1"), net);
  assert.equal(ipGroup("::1"), "0:0:0:0::/64");
});

test("mensagem do link de entrada", () => {
  assert.equal(templateError("login", "Olá {nome}! {codigo}"), "Falta {link} nesta mensagem.");
  assert.equal(templateError("login", "{link} {código}"), "{código} não existe. Querias dizer {codigo}?");
  assert.equal(greeting("Olá {nome}! {link}", ""), "Olá! {link}");
});
