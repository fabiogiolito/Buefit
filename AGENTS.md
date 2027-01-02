# Bué FIT!

Loja de marmitas por encomenda (buefit.com): loja, pedidos, agenda de entregas e estatísticas. Âmbito: `public/proposta.html`.
Next.js (App Router, Cache Components), Postgres com Drizzle, uizg. Código em inglês; comentários, textos e valores de domínio em português de Portugal.

## Regras

- A branch de base é `admin`. Nunca fazer merge nem push para `main`, deploy, nem criar recursos na Vercel ou na Neon.
- Fora do âmbito: pagamentos online, apps nativas.
- Mensagens automáticas de WhatsApp só por `sendTemplate()` e, em resposta a uma mensagem do cliente, `sendText()`, em `src/server/whatsapp.ts`. Fora de produção nunca envia: o código de entrada aparece na consola do servidor e os avisos ficam simulados.
- Conteúdo e regras de negócio (preços, pacotes, tamanhos, ingredientes, zonas, mensagens, textos, capacidade) vêm da base de dados e editam-se no admin. Nunca fixos no código.
- Preços, totais e disponibilidade são recalculados e validados no servidor. Nunca confiar no que o browser envia.
- O repositório é público: nada de segredos nem dados de clientes no git.
- Preços "7,60 €" e datas em Europe/Lisbon: usar sempre `src/lib/format.ts` e `src/lib/dates.ts`.
- Nunca usar o emoji da caixa bento. O carrinho vazio é só texto, sem emojis.
- Funciona bem a 390px e 1280px, com teclado e leitor de ecrã.
- Poucas dependências, sem abstrações especulativas. Lógica não trivial leva um teste pequeno com `node:test`.
- Não editar `data/*.js`: a equipa ainda o edita em `main` e esses commits vão ser trazidos para aqui.
- `data/*.js` é a fotografia que lê os pedidos antigos (`/pedido.html?c=…`, em `src/lib/legacy-orders.ts`): não alterar nem reordenar. Só `semanas.js` recebe blocos novos, até ao lançamento.

## Arrancar

```sh
npm install
cp .env.example .env.local   # DATABASE_URL com uma base de dados própria da task, ex. buefit_loja
npm run db:setup             # cria a base de dados, migra e importa data/*.js; pode repetir-se
npm run db:exemplo           # clientes e pedidos fictícios; só numa base local; pode repetir-se
npm run user:create -- email@exemplo.pt "Nome"   # pede a palavra-passe; repetir muda-a
npm run dev
```

Antes de acabar: `npm run lint` (ESLint e TypeScript), `npm test`, `npm run build` (precisa da base de dados), `npm run test:e2e` se a mudança tocar em encomendas, pedidos, menus ou acessos, e o fluxo num browser.

`npm run test:e2e` recria `buefit_e2e` do zero e abre o site em produção numa porta livre (`scripts/e2e.ts`, cenários em `e2e/`). Os textos dos botões são os seletores: mudar um texto pode obrigar a mudar o cenário. Guia técnico em `docs/tecnico.md`, lançamento em `docs/lancamento.md`, guia da equipa em `README.md`: mudar um fluxo ou um botão é mudar também o guia.

## Estrutura

| Pasta | O que tem |
|---|---|
| `src/app/` | Páginas. `page.tsx` e `home-*` são a homepage. `brand.tsx` é a marca (chef e nome), usada também na loja e nos pedidos antigos |
| `src/app/encomendar/`, `src/app/pedido/[token]/` | Loja, finalizar e página pública do pedido. O carrinho vive no `localStorage` (`store.ts`). A entrada está em `phone-login.tsx` (código por WhatsApp), `code-login.tsx` (código de cliente), `login-actions.ts` e `customer-bar.tsx`, que põe os dados do aparelho de acordo com a sessão |
| `src/app/login/` | Entrar na loja, com os mesmos dois formulários. Um link de entrada é `/login#CÓDIGO`: depois do `#` para nunca chegar aos registos do servidor |
| `src/proxy.ts` | Dá o 404 a um token de pedido que não existe, antes de a página começar a ser enviada |
| `src/app/pedido.html/` | Pedidos do site antigo. Não usa a base de dados e os textos ficam no código, de propósito |
| `src/app/admin/(painel)/<secção>/` | Uma pasta por secção, com os seus componentes e `actions.ts`. A navegação está em `admin-shell.tsx` |
| `src/app/admin/(painel)/components/` | Partilhado pelas páginas de conteúdo: `page-header.tsx` (cabeçalho de página e de secção), `save.tsx` (rascunho, `SaveRow` com "Gravar" e "Descartar", gaveta), `item-list.tsx`, `diet-picker.tsx`, `price-input.tsx`, `data-table.tsx` (tabela só de leitura), `filter-bar.tsx` (pesquisa e filtros das listas), `delivery-picker.tsx` (escolher a entrega, na cozinha e no kanban dos pedidos) |
| `src/app/admin/(painel)/agenda/` | Semana, `[dia]/` (rota, vista do estafeta e folha para imprimir), `disponibilidade/` ("Dias de entrega") e `lembrete/` (regista o toque no lembrete) |
| `src/app/page-message.tsx` | A página de erro e o 404, com a marca. `visits.tsx` são as visitas (Vercel Analytics): `publicUrl()` tira tokens e códigos dos endereços |
| `src/app/api/versao/` | A versão publicada, que `new-version.tsx` compara com a do separador aberto no admin |
| `src/app/dev/tema` | Componentes com o tema, só em desenvolvimento |
| `src/app/admin/exportar/[tipo]/` | Os CSV das estatísticas. Fora de `(painel)`: só o `requireUser()` protege a rota |
| `src/lib/` | Lógica pura, usada no browser, no servidor e nos testes: preços, datas, entregas, formatos, telemóvel, tempos de bloqueio (`lockout.ts`) |
| `src/db/` | `schema.ts` (comentado, ler primeiro), `settings.ts` (tipos e valores iniciais das definições), `index.ts` (`db`), `catalog.ts` (`readCatalog()`, `readActiveMenu()`, `readSettings()`, sem cache), `orders.ts` (os pedidos no admin e a cozinha), `agenda.ts` (semana, rota, entregar, cobrar, lembretes), `revenue.ts` (a regra da receita), `stats.ts`, `export.ts`, `customers.ts` (encontrar, juntar e apagar clientes), `addresses.ts` (moradas dos clientes), `credits.ts` (créditos dos clientes: saldo, atribuir, descontar), `customer-login.ts` (códigos por WhatsApp, códigos de cliente e sessões na loja), `codes.ts` (gerar e ler referências e códigos de cliente), `team.ts`, `notices.ts` (fila e estados dos avisos por WhatsApp), `legacy-import.ts` (pedidos antigos por link ou código BF-), `safe-errors.ts` (tira os valores dos erros da base de dados, que são dados de clientes). Recebem `db`/`tx` e não verificam a sessão: isso é de quem chama |
| `src/server/` | Só servidor: `auth`, `admin` (resultados e leitura de campos das actions de conteúdo), `cache`, `catalog`, `settings`, `delivery`, `orders` (os pedidos da loja: `createOrder()`, `getPublicOrder()`), `customer` (cookie e `currentCustomer()`), `whatsapp`, `notices` (enviar os avisos), `move-orders` (mover vários pedidos de estado), `whatsapp-webhook`, `request` (IP e código dos erros) |
| `scripts/` | Migrar, importar, criar utilizador, dados de exemplo. `test-hooks.ts` deixa os testes importar `@/` e `src/server` |
| `javascript/funcoes.js` | Do site antigo. Os testes de preços e de pedidos antigos comparam com ele, até ao lançamento |

`src/lib`, `src/db` e `scripts/` também correm diretamente no Node: aí os imports são relativos e com `.ts`, sem `@/` nem `server-only`. No resto usa-se `@/`.

## Base de dados

- Dinheiro em cêntimos inteiros (`…Cents`). Datas de calendário são texto `AAAA-MM-DD`; instantes são `Date`.
- Um menu da semana tem `startsOn` e `endsOn` (incluídos), que são só os dias de entrega (`openDays()`, em `src/lib/delivery.ts`), e `ordersFrom`, o instante em que começa a aceitar encomendas. No site está um de cada vez, escolhido por `activeMenu()` (`src/lib/menu.ts`): dos publicados que já aceitam encomendas e ainda não acabaram, o que tem as entregas mais tarde. Nunca perguntar de outra forma qual é o menu ativo. A restrição `weekly_menus_no_overlap`, escrita à mão na migração, impede dois publicados com dias em comum. No admin, um dia fora do intervalo só avisa.
- `ordersFrom` vem preenchido com o fim do prazo da última entrega antes de `startsOn` (`previousCutoff()`, em `src/lib/delivery.ts`) e acompanha `startsOn` enquanto `ordersFromEdited` for `false`. Mudar as regras ou os dias especiais não mexe nos menus já gravados: `/admin/menu` avisa se ficar um período sem encomendas (`orderGaps()`).
- Mudar o esquema: editar `schema.ts`, `npm run db:generate -- --name o_que_muda`, `npm run db:migrate`. Nunca editar uma migração já entregue. O esquema cobre a proposta toda, por isso confirmar primeiro que é mesmo preciso.
- Itens usados arquivam-se: `active = false` esconde, `archivedAt` arquiva (e implica `active = false`). O Postgres recusa apagar o que já está num pedido, por isso editar um menu ou uma lista é atualizar as linhas, não apagar e voltar a inserir.
- `violates` são as dietas que o item não respeita: `[]` respeita todas, `null` está por classificar. Pokes, sobremesas e menus importados estão a `null`: a loja nunca os pode mostrar como seguros. O filtro de restrições só existe em "Monta a tua" (`diet-filter.tsx`): desativa o que não é compatível, e o que está por classificar tem de o dizer.
- `unreviewed` são as dietas criadas depois de o item ser classificado e ainda por rever. Fora do admin, passar sempre os itens por `safeDiets()` (`readCatalog()` e `readActiveMenu()` já o fazem), que as junta a `violates`.
- Preço de um item = patamar de quantidade 1 da categoria (e do tamanho, nas marmitas) + `extraCents`. Sem esse patamar ativo, o grupo não está à venda.
- `orders.reference` é o que identifica o pedido para clientes e equipa (`orderNumber("K7M2QX")` dá `#K7M2QX`): aleatória, única e só para mostrar, não abre nada. `orders.id` é interno: só nos endereços do admin e na pesquisa, por causa dos números antigos.
- O link público usa sempre `orders.token` (`randomOrderToken`: a referência e 8 caracteres ao acaso, `/pedido/K7QF2M-V4XN8RTB`) e não mostra notas internas.
- Nada do que chega ao browser de um cliente leva `orders.id` nem `customers.id`: para o cliente usa-se `customers.publicId`. A exceção é o "Abrir no admin" da página do pedido, que só lê o id (`orderIdByToken()`) depois de `getUser()` confirmar a sessão da equipa.
- Os preços gravados (`unitPriceCents`, `extraCents`, `subtotalCents`) são sempre os normais. `orders.discountCents` é o desconto todo e soma três partes: `customerDiscountCents` (do cliente), pacotes (explicados em `packs`) e `manualDiscountCents` (dado à mão). O valor dos pacotes é o que sobra das outras duas.
- Desconto do cliente: `customers.discountPercent`. Cada pedido guarda a percentagem com que foi feito (`customerDiscountPercent`) e cada item o desconto por unidade; mudar a ficha não muda pedidos. As contas são só em `src/lib/pricing.ts`: `off()` (uma parcela), `customerDiscount()` (uma unidade) e `customerGroups()` (pacotes), que se aplica aos grupos antes de `orderTotals()` e `packProgress()`.
- Na loja só tem desconto o cliente da sessão, e a percentagem lê-se dentro da transação. Sem sessão, preço normal, e nenhuma resposta diz que o número tem desconto. No admin, o browser só envia `applyDiscount`; a percentagem é a do pedido ou, se não tiver, a do cliente. `missedDiscount()` decide quando avisar a equipa.
- O cliente e a percentagem nunca entram numa função com `"use cache"`: `getCatalog()` traz preços normais e é `shopData()` que recebe a percentagem, por visita. Os dois preços mostram-se com `Price` e, em etiquetas, `priceText()` (`src/app/encomendar/price.tsx`).
- Receita: a regra só existe em `src/db/revenue.ts`. Qualquer soma nova parte de `revenueOrders()`, em SQL. A data é a de entrega.
- Créditos: o saldo de um cliente é a soma de `credit_movements`, no total e em cada origem (`troca` ou `pago_antes`), e nunca é negativo. Só `settleOrder()` e `addMovement()` gravam movimentos. `orders.creditCents` é sempre −(soma dos movimentos do pedido), gravado na mesma transação; `tradeCreditCents` é a parte de trocas.
- Falta cobrar = total − créditos − recebido (`dueCents()`, em `src/lib/credits.ts`), nunca o total. `pago` exige créditos + `receivedCents` ≥ total. Quem muda o estado, o total ou os créditos de um pedido passa por `settleOrder()`.
- Ordem dos bloqueios: `lockDeliveryDate()`, `lockCustomers(tx, "partilhado")`, linha do pedido ou do código, linha do cliente.
- Os créditos de troca são um desconto e não contam na receita; os pagos antes contam na entrega, e o dinheiro deles vê-se à parte em `creditLoads()`.
- O saldo e os dados da ficha só se mostram a quem tem sessão, por `currentCustomer()`. Sem sessão, a loja só pode usar `anyCredits()`, que não olha ao telemóvel, e nenhuma resposta diz se um número já é cliente.
- A definição `login.mode` diz como se faz o pedido: `livre` (por omissão) ou `confirmar`, que só tem efeito com o envio por WhatsApp ligado. Perguntar sempre a `asksCode()`, em `src/server/whatsapp.ts`; `createOrder()` volta a verificar.
- Código de cliente: 24 caracteres (118 bits), reutilizável e sem prazo. Só se guarda o hash (`customers.accessCodeHash`), por isso só se mostra ao criar. Criar outro, anular ou mudar o telemóvel invalida-o e termina as sessões. Nunca escrever um código em logs nem num endereço antes do `#`.
- `code_failures` conta os códigos de cliente errados por IP (IPv6 por /64). Verificar um código é só com `redeemCustomerCode()`: três erros bloqueiam 1 minuto, e depois cada vez mais. A resposta nunca diz porque falhou. O bloqueio não impede encomendar nem entrar por WhatsApp.
- `customer_sessions` são os aparelhos onde o cliente entrou, e `login_codes` os códigos das últimas 24 horas, que também servem para os limites. Só guardam hashes. Os limites globais e os países estão na definição `login`.
- `orders.phoneVerified`: `true` com sessão, por WhatsApp ou código de cliente ("Cliente identificado"), `false` num pedido da loja por confirmar, `null` quando não se aplica (feito à mão, importado, antigo, apagado ou com o número mudado pela equipa).
- Um pedido da loja sem sessão nunca usa créditos nem muda uma ficha: só preenche o que lá falta. O token da sessão vem do cookie, nunca do corpo do pedido.
- Mudar o telemóvel de um cliente termina as sessões dele e anula o código (`updateCustomer()`). Ao juntar, fica o código do registo que fica, ou o do outro se esse não tiver.
- Ligar um telemóvel a um cliente é sempre com `findOrCreateCustomer()`, que segue `customers.mergedIntoId` (registos juntos). Listas de clientes excluem quem o tem preenchido.
- `orders.customerId` a null é um cliente apagado (RGPD): o pedido fica sem nome, telemóvel, morada nem notas, e mostra-se "Cliente apagado". Uma coluna ou tabela nova com dados de clientes tem de ser limpa em `eraseCustomer()`.
- `order_items` e `order_item_components` copiam textos e preços do momento; os ids são só para estatísticas.
- Mudar o estado de um pedido grava também uma linha em `order_status_history`, na mesma transação. `paymentStatus = 'pago'` exige `paidAt`.
- Criar um pedido: numa transação, `lockDeliveryDate(tx, data)`, depois `getDeliveryDays(tx)`, recalcular os preços com `src/lib/pricing.ts` e gravar.
- Moradas: `customer_addresses`, até 10 por cliente. Só se gravam em `src/db/addresses.ts`, que mantém sempre uma padrão. A linha pode ter só a zona (`address` vazia). Os pedidos guardam o seu texto. Na loja só se veem com sessão; um pedido sem sessão só grava a primeira (`rememberAddress(…, true)`).
- `orders.paymentMethodId` num pedido da loja é a escolha do cliente, não um pagamento: o estado continua `por_combinar`. `null` se os créditos cobrirem tudo ou num pedido antigo.
- Os dias que a loja oferece vêm de `openDays()` (`src/lib/delivery.ts`), igual na página e no servidor: os do menu ativo ou, sem nenhum, os da primeira semana com dias.
- `src/lib/delivery.ts` é o único sítio que decide se um dia tem entregas. Quem muda regras ou dias especiais passa por `changeAvailability()` (agenda), que chama `lockAvailability(tx)` e devolve os pedidos que ficariam num dia fechado.
- A Cozinha trabalha por entrega, com `?dia=` no endereço: a lista vem de `readDeliveries()` (`src/db/agenda.ts`) e escolhe-se no `DeliveryPicker`.
- Estados: `criado` → `confirmado` → `em_preparacao` → `entregue`, e `cancelado` à parte. `confirmedStatuses` (`src/lib/orders.ts`) e `isConfirmed()` dizem a partir de quando um pedido conta para a cozinha, rota, receita e créditos. Um criado ocupa lugar no dia, mas mostra-se à parte, como "por confirmar", e nunca se soma.
- Um pedido registado à mão nasce confirmado (`createOrder()`, em `src/db/orders.ts`): o histórico leva as duas passagens e os créditos descontam-se ao gravar. Cancelar é possível em qualquer estado e `restoreOrder()` lê do histórico para onde voltar.
- Confirmar (de criado para confirmado ou em preparação) passa sempre por `openApproval()`, em `pedidos/approval.tsx`. O dia confirma-se ou muda-se com o `day` de `changeStatus()`, que recusa se o dia já não for o que a pessoa via.
- Mover vários pedidos de estado passa sempre por `moveOrders()` (`src/server/move-orders.ts`), que verifica, move e anula com o mesmo código. Ao sair de criado fica de fora tudo o que a janela de um só pedido assinalaria. Um só pedido muda com `useStatusChange()` (`pedidos/status-actions.tsx`), na lista e no kanban (`orders-board.tsx`, `?modo=kanban&dia=`).
- A página de um pedido abre em leitura (`[id]/order-summary.tsx`): pedido, pagamento e créditos só mostram campos depois de um botão, com `useEditMode()`, e só gravam num botão com nome. As etapas do topo vêm de `orderSteps()` (`src/lib/orders.ts`), do estado e do histórico.
- `confirmationMessage()`, em `src/lib/messages.ts`, é a única que escreve a mensagem de confirmação ao cliente.
- `routePosition`, o lembrete e `dispatchedAt` ("A caminho", que não é um estado) são do dia: mudar a data de um pedido limpa-os. Gravam-se sem mexer em `updatedAt`, para não dar conflito a quem tem o pedido aberto.
- Avisos por WhatsApp (`order_notices`): só nascem em `queueNotice()` (`src/db/notices.ts`), na transação que muda o pedido, e saem 30 segundos depois com `scheduleNotices()`. As páginas de pedidos e do dia enviam os que ficaram para trás com `sendOverdueNotices()`, nunca com `after()` direto: numa pré-leitura o `fetch()` falha. A chave única garante um só por pedido, ou por entrega no "a caminho". Uma falha nunca se repete sozinha nem trava o trabalho da equipa.
- Quem recebe decide-se em `noticeBlock()` e quando em `noticeApplies()` (`src/lib/notices.ts`), ao pôr em fila e outra vez ao enviar. `orders.noticesConsent` só fica `true` num pedido da loja que mostrou a frase; não usar `phoneVerified` para isto.
- Os textos em `src/lib/notices.ts` têm de ser iguais aos aprovados pela Meta: são a exceção à regra de os textos virem da base de dados.
- `whatsapp_contacts` tem quem respondeu ou pediu para parar, por telemóvel. Nunca guardar o texto recebido, nem o id das mensagens da Meta.
- O webhook é `src/app/api/whatsapp/`, público e protegido pela assinatura; a lógica está em `src/server/whatsapp-webhook.ts`. Tem de aguentar notificações repetidas e fora de ordem.
- `src/lib/cart.ts` transforma referências e catálogo em linhas com preço, igual no browser e no servidor. `readCatalog(tx)`, `readActiveMenu(tx, agora)`, `readSettings(tx)` e `readZones(tx)` leem sem cache, dentro da transação.
- Os testes de `src/server/orders.test.ts` e `notices.test.ts` criam e limpam `<base de dados>_test` e `_avisos_test`, e só correm com o Postgres local.
- `legacyCode` e `weekly_menus.legacyKey` guardam os códigos do site antigo, para ler links `pedido.html?c=…`. A chave antiga repete-se entre semanas.

## Ler e publicar

- Loja: `getCatalog()`, `getActiveMenu()` (o que está no site agora), `getSettings()`, `getZones()`, `getPaymentMethods()`, `getGallery()`. Têm `"use cache"`, uma tag e só trazem o que está ativo.
- `getActiveMenu()` guarda em cache as datas e os pratos dos menus, mas escolhe o ativo em cada visita, com a hora real, para trocar no minuto certo: chamar sempre dentro de `<Suspense>`.
- Admin: ler diretamente com `db`, sem cache, depois de `requireUser()`.
- Quem grava chama `publish(área)` de `src/server/cache.ts` no fim da server action, com `catalogo`, `menu`, `loja` ou `site`. O site muda no pedido seguinte.
- Nos formulários do admin, gravar definições com `saveSettingsIfUnchanged()`: recusa se outra pessoa gravou entretanto. Menus e tabelas de preços têm a mesma proteção.
- As fotos e os vídeos vão do browser para o Vercel Blob, com autorização de `src/app/admin/ficheiros/route.ts`. Sem `BLOB_READ_WRITE_TOKEN` só se podem indicar endereços.
- Uma leitura nova com cache leva `"use cache"`, `cacheTag(tags.x)` e `cacheLife("hours")`. Nada de dados de clientes em cache.
- Com Cache Components, `cookies()`, leituras sem cache e `params` têm de estar dentro de `<Suspense>` (no admin, `(painel)/loading.tsx` já trata disso). `new Date()` numa página só depois de uma leitura dinâmica.

## Autorização

`await requireUser()` é a primeira linha de todas as páginas, server actions e route handlers do admin, exportações incluídas. O layout não chega. As server actions são endereços públicos: validar sempre os campos recebidos.

```ts
"use server";
export async function saveZone(form: FormData) {
  await requireUser();
  const feeCents = parseEuro(String(form.get("fee")));
  if (feeCents === null) return { error: "Taxa inválida." };
  await db.update(zones).set({ feeCents }).where(eq(zones.id, Number(form.get("id"))));
  publish("loja");
}
```

`src/server/access.test.ts` falha se uma página, action ou rota do admin não a tiver. Uma nova que seja pública de propósito escreve-se lá.

Ao desativar alguém ou mudar uma palavra-passe, apagar também as `sessions` dessa pessoa.

## Interface

- Procurar primeiro no uizg (https://uizengarden.vercel.app/, lista em `node_modules/uizg/src/components/index.ts`). O uizg não se edita aqui: se faltar algo, dizê-lo no resumo da task.
- Estilos com os tokens CSS (`var(--space-4)`, `var(--color-text-muted)`…). O tema está em `src/app/theme.css`: só tema claro, títulos em `var(--font-heading)`, contraste AA, botões em pílula e contornos com `var(--border-width)` (2px; linhas divisórias em 1px). Ver em `/dev/tema`.
- Os textos dos componentes do uizg vêm em português com `Portuguese` (`src/app/portuguese.tsx`), à volta da loja, do `/login` e do admin. Uma página pública nova que use componentes com textos (janelas, avisos, telemóvel, quantidades…) tem de o ter. A homepage não o carrega: dá só os textos do carrossel. Passar etiquetas à mão só quando dizem mais do que as do uizg.
- `src/app/uizg.css` só tem as folhas dos componentes que o site usa. Ao usar um componente novo, `npm test` falha e mostra a lista a copiar.
- `data-touch="auto"` no `<html>` dá 44px a campos e botões em ecrãs táteis; os botões `sm` ficam com o mesmo aspeto e uma área de toque de 44px, por isso dois na vertical precisam de espaço entre eles.
- Reordenar é com `SortableList` e `handle`, que também funciona com o dedo, e sempre com outra forma que não arrastar (`moveButtons` ou o menu do item).
- Páginas para imprimir: classe `print-page` e `(painel)/print.css`, que tira a moldura do admin.
- Listas vazias usam `EmptyState` (`sm` dentro de cartões e secções), com ícone, título, frase e o passo seguinte. Distinguir "ainda não há nada", que cria o primeiro, de "nada corresponde", que diz o que se procurou (`describeFilters()`) e limpa os filtros (`ClearFilters`). Antes de abrir uma gaveta a partir dele, passar o foco para o botão do cabeçalho.
- Listas com filtros usam `FilterBar`, com o estado no URL. Os campos vêm de uma função no `query.ts` da secção, usada pela barra e pela página.
- `toast()` e `confirm()` já funcionam em todo o admin.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
