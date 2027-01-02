# Bué FIT!: guia da equipa

Este guia é para quem gere as encomendas. Tudo se faz em **buefit.com/admin**, no computador ou no telemóvel.

> **Os menus já não se editam no GitHub.** Pratos, preços, zonas e textos mudam-se no admin e aparecem logo no site. A pasta `data/` serve para abrir os links de pedidos antigos: não se mexe nela.

Para programadores: [guia técnico](docs/tecnico.md) e [lista de lançamento](docs/lancamento.md).

## Entrar

1. Abre buefit.com/admin, escreve o email e a palavra-passe e carrega em **Entrar**.
2. Para mudar a tua palavra-passe: **Equipa** → **Mudar a minha palavra-passe**.
3. Para dar acesso a alguém: **Equipa** → **Novo utilizador** → **Criar utilizador**. A palavra-passe só aparece uma vez: copia-a e envia-a à pessoa.
4. Alguém esqueceu-se dela? **Repor palavra-passe**. Alguém saiu da equipa? **Desativar**.

## Um pedido, do WhatsApp à entrega

O pedido entra em **Pedidos** no momento em que o cliente o confirma, antes de a mensagem chegar ao WhatsApp. Cada um tem uma referência, por exemplo `#K7QF2M`.

1. Chegou a mensagem do cliente: abre o link e carrega em **Abrir no admin**. O pedido está em "Criado", por confirmar.
2. **Confirmar** abre uma janela com o dia de entrega. Deixa-o ou escolhe outro e carrega em **Confirmar**. A mensagem para o cliente aparece pronta a enviar. É a partir daqui que o pedido entra na cozinha, na rota e nas estatísticas.
3. **Iniciar preparação** quando a cozinha começa.
4. **Marcar entregue** no fim. Na Agenda, o botão é **Entregue**.

No topo de cada pedido vês as quatro etapas, com a data e quem as fez. Por baixo está o botão para o passo seguinte. No telemóvel, o botão está na barra do fundo.

- O pedido abre só para ver. Para mudar itens, morada, dia ou notas: **Editar pedido** e, no fim, **Gravar alterações**. **Cancelar** deixa tudo como estava.
- Enganaste-te? Carrega em **Anular** no aviso que aparece. Para ir para outro estado, usa os três pontos ao lado do botão.
- O pedido não vai para a frente? **Cancelar pedido**. Está à vista na página de um pedido em "Criado"; na lista e nos outros estados, nos três pontos. Os créditos voltam ao cliente e o lugar no dia fica livre. O cliente não é avisado: fala com ele. **Repor** devolve o pedido ao estado em que estava.
- O pagamento regista-se no pedido: **Registar pagamento**, escolhe **Por combinar**, **A cobrar** ou **Pago** e o método, e carrega em **Gravar pagamento**. O método que o cliente escolheu ao encomendar já vem selecionado; a escolha dele não quer dizer que pagou.
- Para usar ou deixar de usar os créditos do cliente: **Alterar créditos** e **Gravar créditos**.
- O **Histórico** completo está no fim da página, recolhido.
- "Número por confirmar" quer dizer que o cliente não entrou na loja. Confirma pelo WhatsApp que é mesmo ele.
- Um pedido que fica em "Criado" ocupa um lugar no dia, mas ainda ninguém o confirmou. Se a mensagem não chegou, fala com o cliente. O aviso no topo de **Pedidos** diz quantos são.

### Ver os pedidos em kanban

Em **Pedidos**, troca **Lista** por **Kanban** para ver uma coluna por estado. Abre na próxima entrega; escolhe outra em **Entrega**, ou **Todas as próximas entregas**. Os cancelados só se veem na lista.

- **Mudar um pedido**: arrasta o cartão para outra coluna, ou usa os três pontos do cartão. No telemóvel e com o teclado, usa os três pontos. Confirmar abre a mesma janela de sempre.
- **Mover todos**, no topo de uma coluna, passa de uma vez todos os pedidos que lá vês, com os filtros aplicados. Antes de gravar, a janela diz quantos passam, quantos clientes são avisados e quem fica de fora.
- Fica de fora o que alguém tem de decidir: o dia já passou, está fechado, cheio ou fora das datas do menu, o saldo de créditos não chega, o cliente quer usar créditos e não está identificado, ou o número tem um desconto que o pedido não aplicou. Confirma esses um a um.
- **Mover todos** nunca regista dinheiro recebido: o que está por cobrar continua por cobrar.
- Enganaste-te? Tens 30 segundos para carregar em **Anular**. Os pedidos voltam ao estado anterior, os créditos são repostos e os avisos que ainda não saíram já não saem.

## Cozinha e entregas do dia

- **Cozinha**: escolhe a entrega e vê quantas marmitas, pokes e sobremesas fazer, por prato e tamanho. **Imprimir** faz a folha. Os pedidos por confirmar só contam se os incluíres.
- **Agenda**: mostra a semana. Abre um dia para ver as entregas por zona e pôr a rota por ordem.
  - **Preparar** é para organizar. **Estafeta** é a vista grande para a rua, com **Mapa**, **Ligar**, **Cobrado** e **Entregue**.
  - **Enviar lembrete** abre o WhatsApp com a mensagem escrita.
  - **A caminho** marca que a entrega saiu.

## Publicar o menu da semana

1. **Menu da semana** → **Novo menu**. Escolhe a semana e, se ajudar, copia os pratos de outra. Carrega em **Criar rascunho**.
2. Confirma o primeiro e o último dia de entrega e quando começa a aceitar encomendas.
3. Em **Marmitas**, usa **Colar lista** para colar os pratos todos de uma vez, ou **Juntar prato**. O mesmo para sopas e sumos.
4. Em **Dietas**, marca o que cada prato não respeita. Um prato por classificar nunca aparece como seguro.
5. **Gravar menu**, no fim de qualquer secção, grava o menu todo. Depois **Pré-visualizar** e **Publicar**.

O menu entra no site sozinho à hora marcada e substitui o anterior. Podes preparar várias semanas. Se faltar o menu seguinte, a página avisa.

## Preços, ingredientes e zonas

| O que mudar | Onde |
|---|---|
| Preços, pacotes e tamanhos | **Preços e pacotes** |
| Ingredientes, pokes, sobremesas e categorias novas | **Catálogo**. **Edição rápida** muda vários de uma vez |
| Zonas e taxas, métodos de pagamento, dietas, preço dos pokes | **Loja** |
| Número de WhatsApp e mensagens | **Loja** |
| Textos, fotos e vídeos da página inicial | **Site** |

O topo da página inicial tem três colunas de fotos em movimento, com três fotos ou vídeos cada: mudam-se em **Site** → **Textos** → **Apresentação**. Um lugar vazio leva uma foto da galeria.

Cada grupo tem o seu **Gravar**, no fim: só grava esse grupo e o site muda logo. **Descartar** volta ao que estava. Se saíres com alterações por gravar, a página avisa. Os pedidos já feitos ficam com os preços antigos. Para tirar um item da loja sem o perder, esconde-o ou arquiva-o.

## Dias de entrega

Na loja, o cliente escolhe só entre os dias do menu que está no site. Quando já não sobra nenhum, vê os da primeira semana que tenha dias. No admin podes pôr um pedido em qualquer dia.

- Só um dia: **Agenda**, três pontos do dia → **Fechar o dia** ou **Mudar a capacidade**. **Reabrir o dia** desfaz.
- Férias e feriados: **Agenda** → **Dias de entrega** → **Dias especiais** → **Novo dia especial**.
- Dias da semana, encomendas por dia, antecedência e hora limite: na mesma página, em **Regras gerais**.

Se houver pedidos num dia que vais fechar, aparece a lista antes de gravar. Os pedidos não mudam de dia sozinhos: combina com cada cliente.

## Clientes

A ficha cria-se com o primeiro pedido, ou em **Novo cliente**. Mostra o histórico, os pratos preferidos e as notas internas, que só a equipa vê.

- **Moradas**: até 10 por cliente, uma delas a padrão, que vem escolhida ao encomendar. O cliente vê e muda as mesmas depois de entrar. Uma morada nova num pedido fica guardada. Mudá-las não altera os pedidos já feitos. Em **Novo pedido**, ao escrever o telemóvel, podes escolher uma delas.
- **Desconto**: escreve a percentagem em **Desconto** e carrega em **Gravar**. O cliente só vê o desconto depois de entrar na loja. Os pedidos já feitos não mudam.
- **Link de entrada**: **Criar link de entrada** e envia-o pelo WhatsApp. O cliente entra em qualquer aparelho, vê os seus preços e créditos. Não volta a aparecer: se se perder, **Criar outro link**, e o anterior deixa de funcionar.
- **Créditos**: **Adicionar créditos**, com a origem. *Troca* é uma oferta e conta como desconto. *Pago antes* é dinheiro que já entrou. Descontam-se ao confirmar um pedido em que o cliente os quis usar ou, num pedido à mão, ao criá-lo.
- **Duas fichas da mesma pessoa**: **Juntar com outro cliente**.
- **Pediu para apagar os dados**: **Apagar dados pessoais**. Não se pode desfazer.

## Avisos automáticos por WhatsApp

Só funcionam depois de a conta da Meta estar ligada. Ligam-se em **Loja** → **Avisos automáticos**.

- "Pedido confirmado" sai 30 segundos depois de confirmares. Se carregares em **Anular** antes, não sai.
- "Pedido a caminho" sai 30 segundos depois de marcares **A caminho**.
- O estado vê-se no pedido, em **Avisos ao cliente**. Se falhar, podes **Enviar outra vez** ou mandar a mensagem à mão.
- O cliente pára os avisos ao responder PARAR. Ninguém lê as respostas a esse número.

## Estatísticas e exportação

Escolhe o período em **Estatísticas**. Um pedido conta a partir de "Confirmado", no dia da entrega. **Exportar CSV** tem quatro ficheiros: pedidos, itens, totais e créditos. Os de pedidos e créditos têm contactos de clientes: não os partilhes fora da equipa.

## Pedidos à mão e pedidos antigos

- Encomenda por telefone ou mensagem: **Pedidos** → **Novo pedido**. Nasce logo confirmado, porque já combinaste o dia com o cliente.
- Pedido do site antigo: na mesma página, abre **Importar um pedido antigo** e cola o link ou o código `BF-…`. Traz os itens e os preços que o cliente viu. Falta preencher o cliente, a morada e o dia. Se avisar que os pratos podem não corresponder, confirma-os com o cliente.

## Quando algo corre mal

| O que aconteceu | O que fazer |
|---|---|
| "Há uma versão nova. Recarrega a página." | Grava o que tens a meio e carrega em **Recarregar** |
| "Este pedido mudou entretanto" | Outra pessoa gravou primeiro. Copia o que escreveste, recarrega, carrega em **Editar pedido** e repete |
| Não grava | Confirma a internet e recarrega. Se continuar, tira uma fotografia ao ecrã e pede ajuda |
| O site está sem menu | Publica um em **Menu da semana**. O aviso diz quando entra o próximo |
| Ninguém consegue escolher o dia | Vê em **Agenda** se os dias estão cheios ou fechados |
| Um cliente não consegue entrar | Cria-lhe outro link. Depois de três códigos errados tem de esperar um minuto, mas pode encomendar sem entrar |
| O site não abre | Os pedidos estão guardados. Avisa quem trata do site e recebe as encomendas pelo WhatsApp |
