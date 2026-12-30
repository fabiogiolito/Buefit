CREATE TABLE "customer_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" integer NOT NULL,
	"address" text NOT NULL,
	"zone_id" integer,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_addresses_filled" CHECK ("customer_addresses"."address" <> '' or "customer_addresses"."zone_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "customers" DROP CONSTRAINT "customers_last_zone_id_zones_id_fk";
--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_zone_id_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."zones"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_addresses_customer_id_index" ON "customer_addresses" USING btree ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_addresses_one_default" ON "customer_addresses" USING btree ("customer_id") WHERE "customer_addresses"."is_default";--> statement-breakpoint
-- Escrito à mão: a morada e a zona de cada cliente passam a ser a morada padrão, antes de as colunas saírem.
INSERT INTO "customer_addresses" ("customer_id", "address", "zone_id", "is_default")
SELECT "id", trim(coalesce("last_address", '')), "last_zone_id", true FROM "customers"
WHERE trim(coalesce("last_address", '')) <> '' OR "last_zone_id" IS NOT NULL;--> statement-breakpoint
-- Escrito à mão: a mensagem do pedido passa a dizer o pagamento.
UPDATE "settings" SET "value" = jsonb_set("value", '{order}', to_jsonb(("value"->>'order') || E'\nPagamento: {pagamento}')), "updated_at" = now()
WHERE "key" = 'messages' AND strpos("value"->>'order', '{pagamento}') = 0;--> statement-breakpoint
ALTER TABLE "customers" DROP COLUMN "last_zone_id";--> statement-breakpoint
ALTER TABLE "customers" DROP COLUMN "last_address";