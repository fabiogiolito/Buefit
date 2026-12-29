/* '911 832 176', '+351 911-832-176', '00351911832176' → '+351911832176'. null = inválido.
   Sem indicativo assume Portugal, e aí só aceita telemóveis (9 dígitos a começar por 9). */
export function normalizePhone(input: string): string | null {
  let digits = input.trim().replace(/[\s().-]/g, "").replace(/^00/, "+");
  if (/^9\d{8}$/.test(digits)) digits = `+351${digits}`;
  else if (/^3519\d{8}$/.test(digits)) digits = `+${digits}`;
  if (digits.startsWith("+351")) return /^\+3519\d{8}$/.test(digits) ? digits : null;
  return /^\+[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/* '+351911832176' → '+351 911 832 176'; outros países ficam como estão. */
export const formatPhone = (phone: string) => phone.replace(/^(\+351)(\d{3})(\d{3})(\d{3})$/, "$1 $2 $3 $4");
