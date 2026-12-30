/* Pesquisa por nome e telemóvel, igual nos pedidos e nos clientes. */
import { sql, type SQL } from "drizzle-orm";

/* Minúsculas e sem acentos: separa as letras dos acentos e deita estes fora. */
export const plainSql = (value: SQL) => sql`lower(regexp_replace(normalize(${value}, NFD), '[\\u0300-\\u036f]', '', 'g'))`;
export const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/* '+351 912-345' → '351912345'; null se não for só um número. */
export const digitsOf = (search: string): string | null => (/^[+\d\s().-]+$/.test(search) && search.replace(/\D/g, "").replace(/^00/, "")) || null;
