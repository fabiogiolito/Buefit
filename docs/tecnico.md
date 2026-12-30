# Guia técnico

Next.js (App Router, Cache Components), Postgres com Drizzle, componentes uizg. As regras do projeto, a estrutura das pastas e as decisões da base de dados estão no [`AGENTS.md`](../AGENTS.md): lê-o antes de mudar código. Isto é só o mapa.

## Arrancar em local

É preciso Node 24 ou mais recente e um Postgres local (testado com o 14).

```sh
npm install
cp .env.example .env.local   # DATABASE_URL com uma base de dados própria
npm run db:setup             # cria a base de dados, migra e importa data/*.js; pode repetir-se
npm run db:exemplo           # opcional: clientes e pedidos fictícios
npm run user:create -- email@exemplo.pt "Nome"
npm run dev
```

Loja em http://localhost:3000, admin em `/admin`, componentes com o tema em `/dev/tema` (só em desenvolvimento). Os códigos de entrada por WhatsApp aparecem na consola: fora de produção nunca se envia nada.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run lint` | ESLint, tipos das rotas e TypeScript |
| `npm test` | Testes com `node:test`. Os de base de dados criam e limpam `<base>_test` e `<base>_avisos_test`, só em local |
| `npm run test:e2e` | Testes no Chrome, a 390 e 1280px. Ver abaixo |
| `npm run build` e `npm start` | Build de produção. O build lê a base de dados |
| `npm run db:generate -- --name o_que_muda` | Cria uma migração a partir de `src/db/schema.ts` |
| `npm run db:migrate` | Cria a base de dados, se faltar, e aplica as migrações |
| `npm run db:seed` | Importa `data/*.js`. Só acrescenta o que falta, nunca altera o que já existe |

## Onde está o quê

- `src/app/`: homepage, loja (`encomendar/`), página do pedido, admin (`admin/(painel)/`, uma pasta por secção).
- `src/lib/`: contas puras, usadas no browser, no servidor e nos testes: preços, datas, entregas, créditos.
- `src/db/`: esquema, consultas e regras com transações. Começar por `schema.ts`.
- `src/server/`: sessão, cache, WhatsApp e o que só corre no servidor.
- `scripts/`: migrar, importar, criar utilizadores, dados de exemplo e testes de ponta a ponta.

## Base de dados e migrações

Muda-se `schema.ts`, gera-se a migração, revê-se o SQL e aplica-se. Uma migração já entregue nunca se edita. As migrações correm à mão, antes do deploy: o build e o código novo contam com elas. Por isso têm de ser compatíveis com a versão que ainda está no ar.

A exceção é a `0015_moradas_e_pagamento`: passa a morada e a zona de cada cliente para `customer_addresses` e apaga as colunas antigas, e acrescenta `Pagamento: {pagamento}` à mensagem do pedido. A versão anterior deixa de conseguir gravar pedidos depois dela: aplicar e fazer o deploy de seguida.

A aplicação usa a ligação *pooled* da Neon; migrações, importação, `pg_dump` e `pg_restore` usam a direta (sem `-pooler` no endereço).

## Finalizar a encomenda

- Dias: `openDays()`, em `src/lib/delivery.ts`, na página e em `createOrder()`.
- Moradas: `src/db/addresses.ts`. As actions do cliente estão em `finalizar/address-actions.ts`: são públicas, e o cliente vem sempre da sessão.
- Pagamento: grava-se em `orders.paymentMethodId` e `orders.useCredits`, sem mexer no estado do pagamento. O método só pode faltar se os créditos cobrirem o total. Se mudar entretanto, o servidor responde `pagamento` com os métodos e o saldo atuais.

## Cache

O catálogo, os menus e as definições ficam em cache com uma tag por área. Quem grava no admin chama `publish(área)` e o site muda no pedido seguinte. Um script fora da aplicação não limpa a cache: depois de correr um em produção é preciso gravar algo na mesma área no admin, ou fazer um deploy. Dados de clientes nunca vão para a cache.

## Testes de ponta a ponta

`npm run test:e2e` apaga e recria `buefit_e2e`, importa o catálogo, cria um utilizador e um menu, faz o build e abre o site numa porta livre. Recusa-se a correr se a base não for desta máquina ou se o nome não acabar em `_e2e`. Usa o Chrome instalado e nunca envia nada pelo WhatsApp.

- Só uma parte: `npm run test:e2e -- --project=390 -g "6\."`.
- Com outra task a testar ao mesmo tempo: `E2E_DATABASE_URL=postgres://localhost:5432/buefit_minha_e2e npm run test:e2e`.
- A loja só mostra uma semana de dias: cada ficheiro começa por `freeDays()`, para os pedidos dos outros não os encherem.
- Quando falha, a gravação fica em `test-results/`: `npx playwright show-trace <ficheiro>`.
- Usa a pasta `.next`: para ver o site com `npm start` a seguir, faz `npm run build` outra vez.

`src/server/access.test.ts` percorre o código e falha se uma página, action ou rota do admin não verificar a sessão. Uma nova que seja pública de propósito escreve-se nesse ficheiro.

## Links antigos

`/pedido.html?c=BF-…` lê os pedidos do site antigo. É uma fotografia: usa só `data/*.js`, nunca a base de dados, e está em `src/lib/legacy-orders.ts`. Por isso `data/` não se reordena nem se corrige, nem mesmo as semanas com chave repetida: um link já enviado passaria a mostrar outros pratos. Os testes comparam com `javascript/funcoes.js`, o código original, que fica até ao lançamento.

## Produção

- Cabeçalhos de segurança em `next.config.ts`. Região das funções em `vercel.json`: Frankfurt, junto da base de dados.
- Visitas com o Vercel Analytics. `src/lib/visits.ts` tira os tokens e os códigos dos endereços e deixa o admin de fora.
- Os erros da base de dados chegam aos registos só com o código, a tabela e a restrição (`src/db/safe-errors.ts`), porque os valores são dados de clientes.
- `/api/versao` diz que versão está publicada, para avisar um separador antigo do admin.

Lançar, fazer cópias e voltar atrás: [`lancamento.md`](lancamento.md).
