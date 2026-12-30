import type { ItemState } from "./actions";

export const itemState = (row: { active: boolean; archivedAt: Date | null }): ItemState => (row.archivedAt ? "arquivado" : row.active ? "ativo" : "escondido");
