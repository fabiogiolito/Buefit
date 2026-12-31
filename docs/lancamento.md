# Lista de lançamento

Por esta ordem. **Os comandos de produção não foram testados**: ainda não há contas de produção. Os locais foram.
Limites e preços vistos na documentação da Vercel e da Neon a 30/12/2026: confirmar antes de pagar.

Quem faz: **F** = Fabio · **E** = equipa Bué FIT! · **T** = quem programa.

Nos comandos, `$DIRETA` é a ligação direta da base de produção e `$POOLED` a ligação *pooled* (com `-pooler`). Escrevem-se assim, para não ficarem no histórico da consola:

```sh
read -rs DIRETA && export DIRETA   # colar e Enter
```

## Antes do dia

### 1. Contas

- [ ] **F, E** Conta Vercel em nome da Bué FIT!, com o plano **Pro**: 20 $ por mês. O gratuito não permite uso comercial ([termos](https://vercel.com/legal/terms), secção 4).
- [ ] **F, E** Conta Neon em nome da Bué FIT!. O plano gratuito tem 1 GB e recupera até 6 horas atrás. O **Launch** é pago pelo uso e recupera até 7 dias: é o recomendado.
- [ ] **E** Aprovar o texto da **política de privacidade**. A loja guarda nome, telemóvel e morada e ainda não tem uma página a explicá-lo. **Pendente.**
- [ ] **F, E** Escolher o dia. Sugestão: logo a seguir a publicar um menu, para o seguinte já se criar no admin.

### 2. Neon

- [ ] **F** Projeto novo em **Frankfurt** (`aws-eu-central-1`). A região não se muda depois. As funções da Vercel já estão em `fra1`, em `vercel.json`.
- [ ] **F** A produção nasce **vazia**. Nunca copiar a base do preview: tem clientes, pedidos e menus fictícios.
- [ ] **F** Branch separada na Neon para as pré-visualizações, que nunca usam a base de produção.
- [ ] **F** Guardar as duas ligações: *pooled* para a aplicação, direta para migrações e cópias.

### 3. Variáveis de ambiente

Na Vercel, em *Settings → Environment Variables*. Modelo em `.env.example`.

| Nome | Para que serve | Onde se obtém | Ambientes |
|---|---|---|---|
| `DATABASE_URL` | Base de dados, ligação *pooled* | Neon | Produção e Preview, com valores diferentes |
| `NEXT_PUBLIC_SITE_URL` | Links dos pedidos e partilha: `https://buefit.com`, sem barra no fim | Fixo | Produção; no Preview, o endereço dele |
| `BLOB_READ_WRITE_TOKEN` | Fotos e vídeos enviados no admin | Criada ao ligar o Blob | Produção e Preview |
| `WHATSAPP_TOKEN` | Enviar mensagens | Meta, utilizador de sistema, permanente | Só Produção |
| `WHATSAPP_PHONE_NUMBER_ID` | Número que envia | Meta | Só Produção |
| `WHATSAPP_API_VERSION` | Versão da API, por exemplo `v27.0` | Meta | Só Produção |
| `WHATSAPP_APP_SECRET` | Confirmar a assinatura do webhook | Meta, definições da app | Só Produção |
| `WHATSAPP_VERIFY_TOKEN` | Palavra inventada, igual à do webhook | Inventar | Só Produção |

- [ ] **F** Preencher as três primeiras. As do WhatsApp podem ficar para depois.
- [ ] **F** Confirmar que *Automatically expose System Environment Variables* está ligado. É o que faz funcionar o aviso de versão nova.

### 4. Blob

- [ ] **F** Criar o armazenamento e ligá-lo ao projeto.
- [ ] **T** Numa pré-visualização, enviar uma foto em **Site → Galeria** e vê-la na página inicial.
- [ ] **T** Apagar a foto de teste, na galeria e no Blob.

### 5. Cópias de segurança

- [ ] **F** Na Neon, pôr a janela de recuperação no máximo do plano.
- [ ] **T** Cópia semanal, guardada fora do repositório. O `pg_dump` tem de ser da versão do servidor ou mais recente (a local é a 14): ver com `pg_dump --version`.

```sh
pg_dump "$DIRETA" -Fc -f "$HOME/buefit-copias/buefit-$(date +%F).dump"
```

- [ ] **T** Restaurar uma cópia numa base local e abrir o site com ela. Uma cópia por experimentar não conta.

```sh
createdb buefit_restauro
pg_restore --no-owner --no-acl -d buefit_restauro "$HOME/buefit-copias/buefit-AAAA-MM-DD.dump"
```

As cópias têm dados de clientes: guardar num sítio privado e apagar as antigas.

## No dia

### 6. Congelar a edição

- [ ] **E** Deixar de editar `data/` no GitHub a partir deste momento.
- [ ] **T** Trazer `main` pela última vez e repetir tudo:

```sh
git switch admin && git pull && git fetch origin && git merge origin/main
npm ci && npm run db:setup
npm run lint && npm test && npm run build && npm run test:e2e
```

- [ ] **T** Confirmar que cada bloco novo de `data/semanas.js` ficou na semana certa em `/admin/menu`. A importação numera os blocos por ordem: se a equipa saltou uma semana, é preciso uma exceção em `scripts/legacy.ts`.

### 7. Preparar a produção

**Antes** do merge, porque o build lê a base de dados.

- [ ] **T** Migrações e importação, com a ligação direta:

```sh
DATABASE_URL="$DIRETA" npm run db:setup
psql "$DIRETA" -c "select count(*), max(year * 100 + week) from weekly_menus"   # 21 semanas e 202653, mais as novas
```

- [ ] **T** Correr outra vez. Tem de dizer `0 itens novos`.
- [ ] **Não** correr `npm run db:exemplo`, que de qualquer forma recusa uma base que não seja local.

### 8. Primeiro utilizador

- [ ] **F** Pede a palavra-passe sem a mostrar. Tem de ser nova: a do preview não se reutiliza.

```sh
DATABASE_URL="$DIRETA" npm run user:create -- email@exemplo.pt "Nome"
```

- [ ] **F** Trocar também a palavra-passe do admin do preview.

### 9. Rever as regras com a equipa

O site ainda não está no ar, mas o admin de produção já se pode abrir a partir de um computador com o projeto, em http://localhost:3000/admin:

```sh
read -rs POOLED && export POOLED
DATABASE_URL="$POOLED" NEXT_PUBLIC_SITE_URL=https://buefit.com sh -c "npm run build && npm start"
```

O que se gravar aqui fica gravado em produção.

- [ ] **E** Dias de entrega, encomendas por dia e hora limite.
- [ ] **E** Preços, pacotes, zonas e taxas.
- [ ] **E** Número de WhatsApp (botão **Testar número**) e mensagens.
- [ ] **E** Menu da semana publicado, com as datas certas.
- [ ] **E** Dietas dos pratos, pokes e sobremesas: tudo o que foi importado está por classificar.

### 10. Lançar

- [ ] **F** Registar o deployment estático que está no ar: `__________________` (Vercel → Deployments → o atual, copiar o endereço).
- [ ] **F** Ligar o **Web Analytics** no projeto. Começa a contar no deploy seguinte. No Pro custa 0,03 $ por cada 1000 visitas.
- [ ] **F** Confirmar no projeto: *Framework Preset* em Next.js e Node 24 ou mais recente.
- [ ] **F** Merge de `admin` em `main`, no GitHub, e esperar pelo deploy.

### 11. Verificar

- [ ] **T** Página inicial, loja e `/proposta.html`, no telemóvel e no computador.
- [ ] **E** Um pedido real completo num iPhone e outro num Android, até à mensagem no WhatsApp.
- [ ] **E** O pedido aparece no admin. Confirmar, entregar e, no fim, **Cancelar pedido** nos de teste.
- [ ] **E** Um link antigo verdadeiro, do WhatsApp, mostra o mesmo que mostrava.
- [ ] **T** Pré-visualização ao partilhar `buefit.com` no WhatsApp.
- [ ] **T** Cabeçalhos, sitemap e admin fechado:

```sh
curl -sI https://buefit.com | grep -iE "content-security|nosniff|referrer|permissions"
curl -s https://buefit.com/sitemap.xml
curl -sI "https://buefit.com/admin/exportar/pedidos" | head -1   # 307
curl -sI https://buefit.com/pedido/errado | head -1              # 404
```

### 12. Primeira semana

- [ ] **T** Todos os dias: erros em *Vercel → Logs*.
- [ ] **E** Todos os dias: pedidos em "Criado" que ninguém confirmou.
- [ ] **T** No fim da semana: uso da base de dados na Neon e gastos na Vercel.
- [ ] **T** Quando estiver estável: apagar `javascript/funcoes.js` e os testes que dependem dele.

Se a importação voltar a correr em produção, fazer um deploy novo ou gravar alguma coisa no admin: um script não limpa a cache do site.

## Voltar atrás

1. [ ] **E** Exportar os pedidos: **Estatísticas → Exportar CSV → Pedidos** e **Itens**. Continuam na Neon, mas o site antigo não os mostra. Os que ainda estão em "Criado" não entram nesse ficheiro: vê-los em **Pedidos**.
2. [ ] **F** *Instant Rollback* para o deployment registado no passo 10:

```sh
vercel rollback <endereço-do-deployment>
```

3. [ ] **F** Reverter o merge em `main`, para o próximo commit não voltar a publicar a versão nova: `git revert -m 1 <commit-do-merge>`.
4. [ ] **F** O rollback desliga a publicação automática em produção. Voltar a ligá-la promovendo o deployment do commit de reversão, no painel ou com `vercel promote <endereço-do-deployment>`, e confirmar que buefit.com o mostra.
5. [ ] **T** Não apagar a base de dados nem reverter migrações.
6. [ ] **T** Para relançar, reverter primeiro o commit de reversão: `git revert <commit-de-reversão>`.

Links de pedidos novos (`/pedido/…`) deixam de abrir no site antigo. Avisar os clientes com entregas marcadas.

## WhatsApp da Meta

O lançamento **não depende disto**. Sem chaves, a loja funciona em pedido livre e com código de cliente, e os avisos ficam simulados.

1. [ ] **E** Conta Meta Business verificada, um número **novo**, só para mensagens automáticas, e um método de pagamento. O número da equipa não serve.
2. [ ] **T** Submeter três modelos em português de Portugal (`pt_PT`), com estes nomes e textos:

**`codigo_entrada`**, categoria autenticação. O texto é fixo e escrito pela Meta. Botão de copiar o código. Um valor: o código de 6 algarismos.

**`pedido_confirmado`**, categoria utilidade:

```
Olá {{1}}! O teu pedido {{2}} da Bué FIT! está confirmado.

Entrega: {{3}}
Pagamento: {{4}}

Dúvidas? Fala connosco pelo WhatsApp {{5}}, onde a equipa responde.
```

**`pedido_a_caminho`**, categoria utilidade:

```
Olá {{1}}! O teu pedido {{2}} da Bué FIT! já saiu para entrega e chega hoje.

Dúvidas? Fala connosco pelo WhatsApp {{3}}, onde a equipa responde.
```

Os dois de pedido têm o rodapé `Para deixar de receber avisos, responde PARAR.` e um botão de endereço, "Ver pedido", com o URL dinâmico `https://buefit.com/pedido/{{1}}`. Os textos vêm de `src/lib/notices.ts`: mudar um lado obriga a mudar o outro.

3. [ ] **F** Preencher as cinco variáveis `WHATSAPP_…` em produção e fazer um deploy.
4. [ ] **T** Webhook na app da Meta: endereço `https://buefit.com/api/whatsapp`, a palavra de `WHATSAPP_VERIFY_TOKEN`, e subscrever `messages`.
5. [ ] **E** Depois do lançamento: ligar os avisos em **Loja**, fazer um pedido real com o próprio número, confirmá-lo no admin e ver se o aviso passa a "Entregue". Se não passar, voltar a desligá-los.
