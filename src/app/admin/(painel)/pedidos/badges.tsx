import { Badge, Button, type IconName } from "uizg";
import { whatsappUrl } from "@/lib/format";
import { paymentLabels, statusLabels, type OrderStatus, type PaymentStatus } from "@/lib/orders";

type Look = { color?: "primary" | "success" | "warning"; variant?: "fill" | "flat" | "outline"; icon?: IconName };
const statusLook: Record<OrderStatus, Look> = {
  criado: { color: "warning", variant: "fill", icon: "clock" },
  recebido: { variant: "outline", icon: "inbox" },
  aprovado: { color: "primary", variant: "flat", icon: "check" },
  em_preparacao: { color: "primary", variant: "fill", icon: "chefHat" },
  entregue: { color: "success", variant: "flat", icon: "checkCheck" },
  arquivado: { icon: "archive" },
};
const paymentLook: Record<PaymentStatus, Look> = { por_combinar: { color: "warning", variant: "flat" }, a_cobrar: {}, pago: { color: "success", variant: "flat", icon: "check" } };

export const StatusBadge = ({ status }: { status: OrderStatus }) => <Badge {...statusLook[status]}>{statusLabels[status]}</Badge>;
export const PaymentBadge = ({ status }: { status: PaymentStatus }) =>
  <Badge {...paymentLook[status]}>{status === "por_combinar" ? "Pagamento por combinar" : paymentLabels[status]}</Badge>;

/* Só nos pedidos feitos na loja; nos outros (null) não se aplica. `asked`: a loja pede para confirmar o número. Quando não pede,
   quase nenhum está confirmado, e só se assinala quem está identificado. */
export const PhoneBadge = ({ verified, asked }: { verified: boolean | null; asked: boolean }) => verified === null || (!verified && !asked) ? null
  : verified ? <Badge color="success" variant="outline" icon="check">Cliente identificado</Badge> : <Badge color="warning" variant="outline" icon="phone">Número por confirmar</Badge>;

/* Só abre a conversa; não envia nada. */
export const WhatsAppButton = ({ phone, ...rest }: { phone: string; size?: "sm" | "md" | "lg"; children?: string; "aria-label"?: string }) =>
  <Button icon="messageCircle" href={whatsappUrl(phone)} {...{ target: "_blank", rel: "noopener noreferrer" }} {...rest} />;
