ALTER TABLE "weekly_menus" ADD COLUMN "orders_from" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "weekly_menus" ADD COLUMN "orders_from_edited" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Menus que já existem: a quinta-feira antes do primeiro dia, às 18:00 de Lisboa, no inverno e no verão.
UPDATE "weekly_menus" SET
  "orders_from" = ("starts_on" - ((extract(isodow from "starts_on")::int + 2) % 7 + 1) + time '18:00') at time zone 'Europe/Lisbon';--> statement-breakpoint
ALTER TABLE "weekly_menus" ALTER COLUMN "orders_from" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "weekly_menus" ADD CONSTRAINT "weekly_menus_orders_from" CHECK (("weekly_menus"."orders_from" at time zone 'Europe/Lisbon')::date <= "weekly_menus"."ends_on");
