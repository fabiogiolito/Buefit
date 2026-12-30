/* Bloqueio de quem erra o código de cliente. */
const MINUTES = [1, 5, 15, 30, 60];

/* Segundos de bloqueio depois do erro número `failures`: nada nos dois primeiros, depois 1, 5, 15, 30 e 60 minutos, e daí a duplicar até 24 horas. */
export function lockSeconds(failures: number): number {
  const step = failures - 3;
  if (step < 0) return 0;
  return 60 * (MINUTES[step] ?? Math.min(60 * 2 ** (step - MINUTES.length + 1), 24 * 60));
}

/* 60 → '1 minuto'. Arredonda para cima: nunca promete menos do que falta. */
export function waitText(seconds: number): string {
  const [n, one, many] = seconds < 60 ? [Math.ceil(seconds), "segundo", "segundos"] : seconds < 3600 ? [Math.ceil(seconds / 60), "minuto", "minutos"] : [Math.ceil(seconds / 3600), "hora", "horas"];
  return `${n} ${n === 1 ? one : many}`;
}

/* Quem tem IPv6 recebe uma rede inteira (/64) e muda de endereço à vontade: conta a rede. */
export function ipGroup(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip.replace(/^::ffff:/i, "");
  const [head, tail = ""] = ip.toLowerCase().split("%")[0].split("::");
  const parts = head.split(":").filter(Boolean);
  if (ip.includes("::")) while (parts.length < 8 - tail.split(":").filter(Boolean).length) parts.push("0");
  return `${[...parts, ...tail.split(":")].slice(0, 4).map((p) => p.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
