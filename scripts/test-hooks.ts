/* Deixa os testes importar src/server diretamente no Node: resolve `@/` e ignora o `server-only`. */
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";

const src = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    if (/^next\/\w+$/.test(specifier)) return next(`${specifier}.js`, context);
    const path = specifier.startsWith("@/") ? new URL(specifier.slice(2), src) : /^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith(src.href) ? new URL(specifier, context.parentURL) : null;
    if (!path) return next(specifier, context);
    const file = [path.href, `${path.href}.ts`, `${path.href}/index.ts`].find((f) => /\.\w+$/.test(f) && existsSync(new URL(f)));
    return next(file ?? specifier, context);
  },
});
