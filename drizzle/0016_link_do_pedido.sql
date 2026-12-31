-- Os links passam a ser a referência e 8 caracteres ao acaso. Até aqui só há dados de teste: os links antigos deixam de abrir.
-- 0 e 1 não existem no alfabeto dos códigos; os primeiros 8 algarismos de um uuid v4 são todos aleatórios.
UPDATE "orders" SET "token" = "reference" || '-' || translate(upper(left(gen_random_uuid()::text, 8)), '01', 'GH');
