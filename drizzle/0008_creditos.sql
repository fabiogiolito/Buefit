CREATE TYPE "public"."credit_kind" AS ENUM('atribuicao', 'retirada', 'desconto', 'devolucao');--> statement-breakpoint
CREATE TYPE "public"."credit_source" AS ENUM('troca', 'pago_antes');--> statement-breakpoint
CREATE TABLE "credit_movements" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "credit_movements_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"customer_id" integer,
	"kind" "credit_kind" NOT NULL,
	"source" "credit_source" NOT NULL,
	"amount_cents" integer NOT NULL,
	"order_id" integer,
	"payment_method_id" integer,
	"received_on" date,
	"user_id" integer,
	"note" text,
	"key" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_movements_key_unique" UNIQUE("key"),
	CONSTRAINT "credit_movements_sign" CHECK ("credit_movements"."amount_cents" <> 0 and ("credit_movements"."amount_cents" > 0) = ("credit_movements"."kind" in ('atribuicao', 'devolucao'))),
	CONSTRAINT "credit_movements_order" CHECK (("credit_movements"."order_id" is not null) = ("credit_movements"."kind" in ('desconto', 'devolucao'))),
	CONSTRAINT "credit_movements_key" CHECK (("credit_movements"."key" is not null) = ("credit_movements"."kind" in ('atribuicao', 'retirada'))),
	CONSTRAINT "credit_movements_paid" CHECK (("credit_movements"."payment_method_id" is not null) = ("credit_movements"."kind" = 'atribuicao' and "credit_movements"."source" = 'pago_antes') and ("credit_movements"."received_on" is not null) = ("credit_movements"."payment_method_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "use_credits" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "credit_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "trade_credit_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "received_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_movements" ADD CONSTRAINT "credit_movements_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_movements" ADD CONSTRAINT "credit_movements_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_movements" ADD CONSTRAINT "credit_movements_payment_method_id_payment_methods_id_fk" FOREIGN KEY ("payment_method_id") REFERENCES "public"."payment_methods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_movements" ADD CONSTRAINT "credit_movements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_movements_customer_id_index" ON "credit_movements" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "credit_movements_order_id_index" ON "credit_movements" USING btree ("order_id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_credits" CHECK ("orders"."credit_cents" between 0 and "orders"."total_cents" and "orders"."trade_credit_cents" between 0 and "orders"."credit_cents");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_received" CHECK ("orders"."received_cents" >= 0);--> statement-breakpoint
-- Até aqui "pago" queria dizer que se recebeu o total. Sem isto a restrição seguinte falhava e o que já foi cobrado passava a "a cobrar".
UPDATE "orders" SET "received_cents" = "total_cents" WHERE "payment_status" = 'pago';--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_paid_covered" CHECK ("orders"."payment_status" <> 'pago' or "orders"."credit_cents" + "orders"."received_cents" >= "orders"."total_cents");