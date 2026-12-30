ALTER TABLE "weekly_menus" ADD COLUMN "starts_on" date;--> statement-breakpoint
ALTER TABLE "weekly_menus" ADD COLUMN "ends_on" date;--> statement-breakpoint
-- Menus que já existem: de segunda a domingo da sua semana ISO.
UPDATE "weekly_menus" SET
  "starts_on" = to_date("year" || '-' || lpad("week"::text, 2, '0'), 'IYYY-IW'),
  "ends_on" = to_date("year" || '-' || lpad("week"::text, 2, '0'), 'IYYY-IW') + 6;--> statement-breakpoint
ALTER TABLE "weekly_menus" ALTER COLUMN "starts_on" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "weekly_menus" ALTER COLUMN "ends_on" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "weekly_menus" ADD CONSTRAINT "weekly_menus_period" CHECK ("weekly_menus"."ends_on" >= "weekly_menus"."starts_on");--> statement-breakpoint
-- O Drizzle não sabe descrever esta restrição: dois menus publicados nunca têm dias em comum.
ALTER TABLE "weekly_menus" ADD CONSTRAINT "weekly_menus_no_overlap" EXCLUDE USING gist (daterange("starts_on", "ends_on", '[]') WITH &&) WHERE ("status" = 'publicado');--> statement-breakpoint
-- Texto inicial novo, só onde ninguém o mudou no admin.
UPDATE "settings" SET "value" = jsonb_set("value", '{menuEmptyText}', '"O menu da semana será adicionado em breve"'), "updated_at" = now()
  WHERE "key" = 'homepage' AND "value"->>'menuEmptyText' = 'O próximo menu está quase a sair.';
