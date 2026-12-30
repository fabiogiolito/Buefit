import { Field, Input, Text } from "uizg";
import type { Period } from "@/lib/menu";
import css from "../components/admin.module.css";

/* Primeiro e último dia do menu. */
export function PeriodFields({ value, errors, onChange }: { value: Period; errors: Record<string, string>; onChange: (change: Partial<Period>) => void }) {
  const field = (name: keyof Period, label: string, min?: string) => (
    <div className={css.grow}>
      <Field label={label} error={!!errors[name]} hint={errors[name]}>
        <Input type="date" min={min} value={value[name]} onChange={(e) => onChange({ [name]: e.target.value })} />
      </Field>
    </div>
  );
  return (
    <div className={css.tight}>
      <div className={css.row} style={{ alignItems: "start" }}>
        {field("startsOn", "Primeiro dia")}
        {field("endsOn", "Último dia", value.startsOn)}
      </div>
      <Text size="sm" tone="muted">Entra no site à meia-noite do primeiro dia e sai no fim do último. Os pratos só se entregam nestes dias.</Text>
    </div>
  );
}
