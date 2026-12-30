/* Os testes e os dados de exemplo só podem tocar numa base de dados desta máquina. */
export function isLocalDatabase(url = process.env.DATABASE_URL): boolean {
  if (!url || !URL.canParse(url)) return false;
  const { hostname, searchParams } = new URL(url);
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname) && !searchParams.has("host"); // ?host= ganha ao do endereço
}
