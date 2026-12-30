/* Modelos de mensagem do WhatsApp: variáveis e validação. O preenchimento é fillTemplate(), em format.ts. */

const common: Record<string, string> = {
  numero: "#K7QF2M",
  nome: "Maria",
  link: "https://buefit.com/pedido/exemplo",
  data: "terça-feira, 29 de dezembro",
  total: "42,00 €",
};

/* Exemplos de cada variável. A mensagem do pedido aceita mais (src/app/pedido/[token]/page.tsx). */
export const messageVariables = (key: string): Record<string, string> => key === "order"
  ? { ...common, dia: common.data, zona: "Lisboa", itens: "- 5x Frango com arroz (M)\n- 1x Sopa de legumes" }
  : key === "login" ? { nome: common.nome, link: "https://buefit.com/login#EXEM-PLOE-XEMP-LOEX-EMPL-OEXE", codigo: "EXEM-PLOE-XEMP-LOEX-EMPL-OEXE" }
  : key === "reminder" ? { ...common, quando: "amanhã" } : common; // {quando}: ver whenText(), em dates.ts

export const requiredVariables: Record<string, string[]> = { order: ["numero", "link"], login: ["link"] };

/* Sem nome, o cumprimento fica "Olá!" em vez de "Olá !". */
export const greeting = (template: string, name: string) => (name ? template : template.replace(/ ?\{nome\}/g, ""));

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

export function templateError(key: string, template: string): string | null {
  if (!template.trim()) return "Escreve a mensagem.";
  const used = [...template.matchAll(/\{([^{}]*)\}/g)].map((match) => match[1]);
  const names = Object.keys(messageVariables(key));
  const unknown = used.find((name) => !names.includes(name));
  if (unknown !== undefined) {
    const plain = unknown.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const [closest] = names.map((name) => ({ name, d: distance(plain, name) })).sort((a, b) => a.d - b.d);
    return `{${unknown}} não existe.${closest.d <= 2 ? ` Querias dizer {${closest.name}}?` : ` Podes usar ${names.map((n) => `{${n}}`).join(", ")}.`}`;
  }
  if (/[{}]/.test(template.replace(/\{[^{}]*\}/g, ""))) return "Há uma chaveta { ou } a mais ou por fechar.";
  const missing = (requiredVariables[key] ?? []).filter((name) => !used.includes(name));
  return missing.length ? `Falta ${missing.map((n) => `{${n}}`).join(" e ")} nesta mensagem.` : null;
}
