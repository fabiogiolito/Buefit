ALTER TABLE "order_status_history" ALTER COLUMN "from_status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "order_status_history" ALTER COLUMN "to_status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'criado'::text;--> statement-breakpoint
-- Escrito à mão: "recebido" e "aprovado" passam a "criado" e "confirmado", e "arquivado" a "cancelado". Um pedido recebido ainda não
-- tinha créditos descontados, por isso volta a criado sem mexer em saldos.
UPDATE "orders" SET "status" = CASE "status" WHEN 'recebido' THEN 'criado' WHEN 'aprovado' THEN 'confirmado' ELSE 'cancelado' END
WHERE "status" IN ('recebido', 'aprovado', 'arquivado');--> statement-breakpoint
UPDATE "order_status_history" SET
	"from_status" = CASE "from_status" WHEN 'recebido' THEN 'criado' WHEN 'aprovado' THEN 'confirmado' WHEN 'arquivado' THEN 'cancelado' ELSE "from_status" END,
	"to_status" = CASE "to_status" WHEN 'recebido' THEN 'criado' WHEN 'aprovado' THEN 'confirmado' WHEN 'arquivado' THEN 'cancelado' ELSE "to_status" END;--> statement-breakpoint
-- As passagens entre criado e recebido deixam de existir. As outras continuam seguidas: cada uma começa onde a anterior acabou.
DELETE FROM "order_status_history" WHERE "from_status" = "to_status";--> statement-breakpoint
DROP TYPE "public"."order_status";--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('criado', 'confirmado', 'em_preparacao', 'entregue', 'cancelado');--> statement-breakpoint
ALTER TABLE "order_status_history" ALTER COLUMN "from_status" SET DATA TYPE "public"."order_status" USING "from_status"::"public"."order_status";--> statement-breakpoint
ALTER TABLE "order_status_history" ALTER COLUMN "to_status" SET DATA TYPE "public"."order_status" USING "to_status"::"public"."order_status";--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "status" SET DEFAULT 'criado'::"public"."order_status";--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "status" SET DATA TYPE "public"."order_status" USING "status"::"public"."order_status";