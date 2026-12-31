import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { test } from "node:test";

test("uizg.css traz as folhas de todos os componentes do uizg que o site usa", () => {
  const used = globSync("src/**/*.tsx").flatMap((file) => [...readFileSync(file, "utf8").matchAll(/import \{([^}]*)\} from "uizg"/g)].flatMap((m) => m[1].match(/(?<!type )\b[A-Z]\w+/g) ?? []));
  const wanted = execFileSync("node", ["node_modules/uizg/src/styles/css-files.mjs", ...new Set(used)], { encoding: "utf8" }).trim();
  const ours = readFileSync("src/app/uizg.css", "utf8").split("\n").filter((line) => line.startsWith("@import") && !line.includes("touch-mode")).join("\n");
  assert.equal(ours, wanted, `Copia esta lista para src/app/uizg.css, e deixa o touch-mode.css no fim:\n${wanted}\n`);
});
