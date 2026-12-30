ALTER TABLE "orders" DROP CONSTRAINT "orders_manual_discount";--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "company_name" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "discount_percent" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "order_items" ADD COLUMN "customer_discount_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_discount_percent" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_discount_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_discount" CHECK ("customers"."discount_percent" between 0 and 100);--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_customer_discount" CHECK ("order_items"."customer_discount_cents" between 0 and "order_items"."unit_price_cents");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_discount" CHECK ("orders"."customer_discount_percent" between 0 and 100);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_manual_discount" CHECK ("orders"."manual_discount_cents" >= 0 and "orders"."customer_discount_cents" >= 0 and "orders"."manual_discount_cents" + "orders"."customer_discount_cents" <= "orders"."discount_cents");