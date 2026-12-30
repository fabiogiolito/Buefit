import { Button, Field, Input, Text } from "uizg";
import { formatMoment, fromLisbonInput } from "@/lib/dates";
import type { DeliveryPlan } from "@/lib/delivery";
import { changeDates, isPeriod, proposedOrdersFrom, type MenuDates, type Period } from "@/lib/menu";
import css from "../components/admin.module.css";

/* Dias de entrega do menu e quando começa a aceitar encomendas. */
export function PeriodFields({ value, errors, plan, onChange }: { value: MenuDates; errors: Record<string, string>; plan: DeliveryPlan; onChange: (dates: MenuDates) => void }) {
  const field = (name: keyof Period, label: string, min?: string) => (
    <div className={css.grow}>
      <Field label={label} error={!!errors[name]} hint={errors[name]}>
        <Input type="date" min={min} value={value[name]} onChange={(e) => onChange(changeDates(value, { [name]: e.target.value }, plan))} />
      </Field>
    </div>
  );
  const proposed = isPeriod({ startsOn: value.startsOn, endsOn: value.startsOn }) ? proposedOrdersFrom(plan, value.startsOn) : null;
  return (
    <div className={css.stack}>
      <div className={css.row} style={{ alignItems: "start" }}>
        {field("startsOn", "Primeiro dia de entrega")}
        {field("endsOn", "Último dia de entrega", value.startsOn)}
      </div>
      <Field label="Aceita encomendas a partir de" error={!!errors.ordersFrom} hint={errors.ordersFrom ?? "Hora de Lisboa. É quando entra no site e substitui o menu anterior."}>
        <Input type="datetime-local" max={value.endsOn && `${value.endsOn}T23:59`} value={value.ordersFrom} onChange={(e) => onChange(changeDates(value, { ordersFrom: e.target.value }, plan))} />
      </Field>
      {proposed && proposed !== value.ordersFrom && (
        <div className={css.row}>
          <Text size="sm" tone="muted">O prazo da entrega anterior fecha {formatMoment(fromLisbonInput(proposed)!)}.</Text>
          <Button size="sm" onClick={() => onChange({ ...value, ordersFrom: proposed, ordersFromEdited: false })}>Usar essa hora</Button>
        </div>
      )}
    </div>
  );
}
