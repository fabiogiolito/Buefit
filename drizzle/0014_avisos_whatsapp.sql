CREATE TYPE "public"."notice_kind" AS ENUM('confirmado', 'a_caminho');--> statement-breakpoint
CREATE TYPE "public"."notice_status" AS ENUM('por_enviar', 'enviado', 'entregue', 'falhou', 'simulado');--> statement-breakpoint
CREATE TABLE "order_notices" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "order_notices_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"order_id" integer NOT NULL,
	"kind" "notice_kind" NOT NULL,
	"key" text NOT NULL,
	"status" "notice_status" DEFAULT 'por_enviar' NOT NULL,
	"send_after" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"claimed_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_notices_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "whatsapp_contacts" (
	"address" text PRIMARY KEY NOT NULL,
	"last_message_at" timestamp with time zone,
	"replied_at" timestamp with time zone,
	"stopped_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "dispatched_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "notices_consent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "order_notices" ADD CONSTRAINT "order_notices_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_notices_order_id_index" ON "order_notices" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_notices_send_after_index" ON "order_notices" USING btree ("send_after") WHERE "order_notices"."status" = 'por_enviar';