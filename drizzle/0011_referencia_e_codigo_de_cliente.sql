CREATE TABLE "code_failures" (
	"ip" text PRIMARY KEY NOT NULL,
	"failures" integer NOT NULL,
	"blocked_until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "public_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "access_code_hash" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "access_code_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_accessCodeHash_unique" UNIQUE("access_code_hash");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_reference_unique" UNIQUE("reference");--> statement-breakpoint
-- Escrito à mão: uma referência aleatória para cada pedido que já existe, repetida se calhar igual a outra.
DO $$
DECLARE
	pedido record;
	nova text;
BEGIN
	FOR pedido IN SELECT "id" FROM "orders" LOOP
		LOOP
			SELECT string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '') INTO nova FROM generate_series(1, 6);
			EXIT WHEN NOT EXISTS (SELECT 1 FROM "orders" WHERE "reference" = nova);
		END LOOP;
		UPDATE "orders" SET "reference" = nova WHERE "id" = pedido."id";
	END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "reference" SET NOT NULL;