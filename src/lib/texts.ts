/* Textos do site: transforma as definições (com listas e objetos) em campos simples, e de volta.
   { steps: [{ title: "Escolhe" }] } ↔ { "steps.0.title": "Escolhe" } */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export function flattenTexts(value: Json, path = ""): Record<string, string> {
  if (typeof value === "string") return { [path]: value };
  if (!value || typeof value !== "object") return {};
  return Object.assign({}, ...Object.entries(value).map(([key, child]) => flattenTexts(child as Json, path ? `${path}.${key}` : key)));
}

/* Cópia com os textos trocados. Só muda campos que já existem e já são texto; o resto ignora-se. */
export function replaceTexts<T extends Json>(value: T, texts: Record<string, string>, path = ""): T {
  if (typeof value === "string") return (Object.hasOwn(texts, path) ? texts[path] : value) as T;
  if (!value || typeof value !== "object") return value;
  const child = (key: string | number, v: Json) => replaceTexts(v, texts, path ? `${path}.${key}` : String(key));
  if (Array.isArray(value)) return value.map((v, i) => child(i, v)) as T;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, child(key, v)])) as T;
}
