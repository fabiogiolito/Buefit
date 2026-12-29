import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // data/ e javascript/ são do site antigo
  globalIgnores([".next/**", "next-env.d.ts", "data/**", "javascript/**", "public/**"]),
]);
