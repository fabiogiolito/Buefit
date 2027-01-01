import type { ReactNode } from "react";
import css from "./data-table.module.css";

export type Column = { label: string; numeric?: boolean };

/* Tabela só de leitura, com os mesmos números do gráfico que a acompanha. A primeira célula dá o nome à linha.
   As tabelas longas ou largas rolam dentro da sua área, também com o teclado. */
export function DataTable({ caption, columns, rows }: { caption: string; columns: Column[]; rows: ReactNode[][] }) {
  return (
    <div className={css.frame}>
    <div className={css.scroll} role="region" aria-label={caption} tabIndex={0}>
      <table className={css.table}>
        <caption className="visually-hidden">{caption}</caption>
        <thead><tr>{columns.map((c, i) => <th key={i} scope="col" data-numeric={c.numeric}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map(([name, ...cells], i) => (
            <tr key={i}>
              <th scope="row">{name}</th>
              {cells.map((cell, j) => <td key={j} data-numeric={columns[j + 1].numeric}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  );
}
