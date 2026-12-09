# Regras de design da Sarah

Tokens em [`tokens.css`](./tokens.css), usados pelo painel e pela documentação. Nenhuma cor, raio ou sombra fora dele. O porquê de várias regras está em [`RESEARCH.md`](./RESEARCH.md). A logo tem regras próprias em [`LOGO.md`](./LOGO.md) e o movimento (cenas, prévias, tutoriais) em [`MOTION.md`](./MOTION.md).

A marca é **Sarah** (sarah.rest) desde outubro de 2026; antes se chamava Glok.

## Marca

- **Logo desenhada numa grade**, não digitada: "sarah" em minúsculas, traço único, só retas e curvas, gerada por `design/logo/build.mjs`. Regras completas em [`LOGO.md`](./LOGO.md).
- **Assinatura = símbolo + nome** (`Logo`) no topo do site, do painel e das docs. Nome sozinho (`Logo symbol={false}`) em rodapés e textos. Símbolo sozinho (`LogoSymbol`, favicon) abaixo de 24px.
- O nome usa a cor do texto (`currentColor`). O símbolo é sempre o "s" escuro no quadrado rosa, nos dois temas. Nunca gradiente, sombra ou uma parte do nome em outra cor.

## Base

- **Escuro por padrão.** Fundo grafite quente `#0c0b0d` (um toque de rosa no preto, para o rosa da marca assentar) com superfícies em camadas (`--surface`, `-2`, `-3`). O tema claro é opcional.
- **Fundo liso.** Sem grade, bolhas desfocadas, gradiente ou brilho atrás do conteúdo. Cor e movimento ficam no produto.
- **Mobile-first.** O CSS começa no celular e cresce em `640`, `940` e `1264px`, os mesmos breakpoints do Stripe.
- **Rolagem no celular.** Conteúdo comprido de qualquer diálogo ou folha rola dentro dele; a página volta a rolar ao fechar, inclusive depois de abrir diálogos sobrepostos. Grades e campos devem caber em 390px sem rolagem horizontal. Alças de arraste surgem após toque prolongado na conta e ocupam só a borda do item; quando ocultas, não reservam espaço nem interceptam toques.
- **Fluido.** Tipografia e espaçamentos com `clamp()`, e laterais com `--gutter` (16–40px). Nada de rolagem horizontal.

## Cor

- **Rosa Sarah** (`--brand`, `#ff3d7f` no escuro, `#d8135c` no claro): ações principais, foco e item ativo. No máximo um botão principal por área. Nenhuma conta que conectamos usa rosa: azul, verde, laranja e violeta já têm dono (ver `RESEARCH.md`).
- **Texto sobre o rosa é tinta escura** (`--brand-ink`, `#1a0510`, 5,9:1). Branco sobre esse rosa não passa contraste; no tema claro o rosa é mais fundo e aí o texto é branco (5:1). Sempre `color: var(--brand-ink)`, nunca `#fff` fixo.
- **Rosa claro** (`--accent`): destaques positivos, como economia e itens marcados. Usar pouco; nunca uma segunda cor gritando.
- **Neutros quentes:** cinzas com um pouco de vermelho (`--text-2` `#bfb6bb`), nunca o cinza azulado de antes.
- **Status** (ok, aviso, erro, info): sempre com texto ou ícone junto, nunca só a cor. O erro (`--bad`) é vermelho-alaranjado, para nunca ser confundido com o rosa da marca.
- **Logos das contas:** os arquivos oficiais de cada marca, desenhados em uma cor só (a do texto) com `ProviderLogo`. Sem quadro branco. O Mercado Pago usa a versão de traço do próprio logo (`mercadopago-mono.svg`).
- **A logo já é o nome.** Nunca logo e nome da conta lado a lado ("ASAAS Asaas"). Use `Via`: texto só quando a conta não tem logo (conta de teste) ou quando o lojista deu outro nome a ela ("Efí loja 2").
- **Gradiente:** nenhum em texto, fundo ou card.
- **Gráficos:** `--series-1..7`, cada cor sempre presa à mesma conta. Nenhuma série é rosa, para não parecer botão.

## Tipo

- **Fontes:** Onest para a interface e JetBrains Mono para códigos e IDs. A Geist saiu porque Asaas, Woovi e Vercel usam a mesma; a Onest tem a geometria redonda que conversa com a logo.
- **Valores grandes cabem no card.** A Onest é mais larga que a Geist: números de destaque (`.stat-value`) usam tamanho pela largura do card (`cqi`), nunca reticências.
- **Títulos:** peso 600–650, `letter-spacing` de −0,025 a −0,055em e altura de linha curta. Quanto maior o título, mais fechado o espaçamento.
- **Valores em dinheiro:** sempre com `tabular-nums` e no formato `R$ 1.234,56`. A API usa centavos; a tela, sempre reais.

## Forma e movimento

- **Raios:** 10px em campos e botões, 18px em cards, 24px em modais e sheets, e pílula nos botões grandes do site.
- **Movimento:** saída com `cubic-bezier(.25,1,.5,1)` e ênfase com `(.05,.7,.1,1)`, em 140, 220 ou 420ms. **As animações sempre rodam:** não há botão de pausa nem desligamento por "reduzir movimento" (decisão do dono, 19/10/2026).
- **Animação mostra o produto trabalhando.** No site, as cenas rodam sozinhas (`useTicker`): param fora da tela e com a aba escondida (economia, não desligamento) e o quadro parado também precisa fazer sentido. Clicar num passo do tutorial pula para ele e o autoplay continua dali. Regras completas, tipos de movimento e como testar em [`MOTION.md`](./MOTION.md).
- **Uma ideia por cena.** Cada animação conta uma coisa só, em no máximo dois tempos. A do topo é o placar de taxas (a mesma venda em cada conta, o marcador vai para a mais barata); regras, queda de conta, Pix Automático e conferência ficam nos capítulos. Nada de KPIs, gráficos e status piscando todos juntos.
- **Movimento tipográfico, não fluxograma.** Só quatro peças: número que rola, palavra que troca, um marcador rosa que desliza entre lugares fixos e passos num compasso (`ui/motion.tsx`, o mesmo no site, no painel, no checkout e nas docs). Caixas ligadas por fios foram recusadas (out/2026).
- **Ritmo calmo:** uma batida a cada 0,76 a 3,8 s, mais lenta quanto mais texto muda. Se precisar explicar a cena em mais de uma frase, ela está complicada demais.
- **Sem enfeite em loop:** nada de marquee, pulso decorativo, glow que segue o mouse ou card que sobe no hover.
- **Foco:** anel duplo (`--ring`), sempre visível. Em campos de texto o foco fica no contorno do campo (`.input:focus-within`), nunca no `<input>` de dentro, senão aparece uma caixa dentro da caixa.

## Componentes

- **Ação que apaga, remove, revoga, cancela ou desconecta é `variant="danger"`**, em todo lugar: na página (Devolver, Cancelar cobrança, Remover logo, Sair da empresa), na linha de uma tabela (Revogar, Remover, Tirar acesso) e no rodapé do diálogo, sempre com a confirmação também em `danger`. Nunca `ghost` ou `secondary` para isso: o mesmo tipo de ação com dois estilos foi apontado pelo dono (out/2026, Devolver × Remover logo).
- **Uma linha só entre duas coisas.** A seção já começa com a própria linha; o que fecha uma seção (último item de uma lista empilhada, última linha de uma cena, a moldura de uma grade) não desenha linha embaixo de si. Duas linhas finas a poucos pixels uma da outra foi apontado na marca e na landing (out/2026). Regras em `site.css` ("Uma linha só") e auditoria em `MOTION.md` ("Testar").
- **Rodapé pequeno igual** (`SmallFooter`) em privacidade, termos, marca e página de pagamento: nome e ano à esquerda, Privacidade · Termos · Marca · Segurança à direita. Só a landing tem o rodapé em colunas. No pagamento os links abrem em outra aba.
- **Links internos não recarregam a página.** `useInPageLinks` (lib/router.tsx) abre `<a href="/privacidade">` dentro do app; `index.html` e o das docs pintam o fundo do tema antes do CSS. Recarregar mostrava um quadro branco com o símbolo no canto.
- **Nada nativo:** sem `select`, `checkbox`, `date` ou `confirm()` do navegador. Use `Select`, `Checkbox`, `Switch`, `Segmented`, `Chips`, `DateRangePicker`, `MoneyInput`, `Stepper`, `useConfirm` e `useToast`.
- **Diálogos** viram **bottom sheet** no celular (com arraste para fechar). Menus e selects também. Nada dentro deles pode ser mais largo que a tela: teste todo diálogo em 390px.
- **Diálogo no desktop:** cabeçalho e rodapé fixos, corpo com rolagem interna discreta e sem rolagem horizontal. Seções usam divisórias e espaço, sem empilhar cartões dentro do modal.
- **Listas** são tabela no desktop e cards tocáveis no celular (`DataList`).
- **Painel no celular:** barra inferior com o botão central **Nova cobrança**. No desktop, menu lateral e `⌘K` para buscar.
- **Toda lista vazia** diz o que fazer e oferece a ação.
- **Nenhum quadrado vazio.** Grade, card ou caixa sem conteúdo aparece como um bloco cinza e parece quebrado. Por isso:
  - `.stats` é flex com `flex-grow`: a última linha sempre se estica, com qualquer quantidade de números. Não volte para `grid` com regras de `nth-child`, que só funcionam para uma quantidade fixa (foi assim que a Conferência ganhou um buraco cinza).
  - Todo card que pode ficar sem dados mostra uma frase no lugar (como o Histórico da cobrança), nunca só o título.
  - Nada de ícone dentro de um quadrado cinza sem significado: número de ordem é número, inclusive o da regra padrão.
- **Avisos** (`Notice`, e o `.callout` das docs no mesmo formato): texto à esquerda e o ícone no canto superior direito, nunca uma coluna de ícone à esquerda com espaço vazio embaixo. O ícone vem do tom (ok, aviso, erro, info) e não do assunto; não passe ícone próprio. No celular o botão fica embaixo do texto; a partir de 640px, ao lado.
- **Listas de cobranças** usam `PaymentRow`: cliente e descrição à esquerda, valor e situação à direita, no celular e no desktop. É assim nas Últimas vendas e nos cards de Pagamentos.
- **Filtros com mais de três opções** viram `Select` no celular; `Segmented` só quando cabe na tela.
- **Código no celular quebra linha** em vez de esconder o final atrás de rolagem lateral.
- **Classes do site começam com `site-`** (`.site-wrap`). Site e painel saem no mesmo CSS, e um `.wrap` do site já encolheu todas as linhas `row wrap` do painel.
- **O endereço diz a empresa.** O painel vive em `dash.<domínio>/<slug>/...` (em localhost e prévias sem subdomínio, em `/app/<slug>/...`). As telas escrevem `/app/...` e `lib/router.tsx` coloca a empresa aberta e tira o `/app` no `dash.`; `/app/...` no `dash.` redireciona, e `www.<domínio>/app/*`, `/login` e `/convite/*` redirecionam para o `dash.`.
- **Um host por papel.** `www.` site, `dash.` painel, `api.` API (o navegador chama `api.<domínio>`, nunca `/api`; `lib/api.ts` → `API`), `docs.` documentação, `checkout.` pagamento (`pay.` segue abrindo links antigos), `oauth.` consentimento de apps (este mantém `/api` próprio para o cookie de sessão nunca sair do host). O cookie de sessão vale para `.<domínio>`, e a API só aceita credenciais de origens nossas (`env.isOwnOrigin`). Nomes podem repetir, o slug nunca: quando há nomes iguais, o seletor mostra o `/slug` embaixo. Links antigos sem empresa (`/app/payments`) vão para a empresa aberta.
- **Menu:** principal → Recebimento (contas, regras, conferência) → Desenvolvedores (webhooks, eventos) → Configuração (Geral, Equipe, Chaves e MCP, OAuth). Item que o cargo não pode ver não aparece.
- **Cargo manda no que aparece.** A tabela de permissões fica em `server/auth.ts` (`ROLE_PERMS` e `RULES`, que nega toda rota não listada) e é copiada em `lib/perms.ts`. Botão de ação que o cargo não pode usar não aparece; a API recusa do mesmo jeito.
- **Nunca pedir F5.** O painel escuta os eventos da empresa ao vivo (SSE em `/api/v1/stream`, `lib/live.ts`): pagou, devolveu ou contestou, toda tela aberta recarrega na hora e aparece um aviso. O stream é renovado a cada 4 min e o navegador reconecta sozinho. Como rede de segurança, `useApi` também recarrega depois de qualquer alteração, quando a aba volta a ficar visível e a cada 30 s (a cada 2 min com o stream aberto). Lista com "Mostrar mais" para de atualizar depois que a pessoa pagina. O que chega ao vivo é marcado: linha nova ou que mudou de situação acende por um instante (`useFreshRows`), e a situação que mudou troca no lugar (`Swap` dentro do `Status`).
- **Checkout ao vivo.** A página de pagamento ouve só o próprio pagamento (`/api/public/payments/:id/stream`, mesmo token do link); a mensagem diz só "mudou" e a página lê de novo. A comemoração de "Pagamento confirmado" toca apenas quando a página viu a cobrança passar de aberta para paga, nunca ao reabrir um link já pago.
- **Sem seleção de texto.** O site é um app: nada fica azul ao tocar ou clicar duas vezes. Só campos, código, IDs (`.mono`) e `.selectable` podem ser selecionados. Documentos (o comprovante) não são selecionáveis: o código se copia com um toque.
- **Comprovante é o próprio cartão pago** (`components/Receipt.tsx`): mesmas linhas finas e fontes do checkout, sem papel, impressora ou cor fora dos tokens. O mesmo conteúdo sai em PDF de verdade (`server/lib/receipt-pdf.ts`, `GET /public/payments/:id/receipt.pdf`) e no Imprimir (`@media print`, 105 mm). O cartão do checkout fica preso no alto: centralizado, ele pulava a cada passo.
- **Listas paginam** com `limit` (1 a 100) e `page` ou `starting_after` (`server/lib/page.ts`); valor fora da faixa é erro 400, nunca o padrão em silêncio. No painel, `usePagedApi` + `MoreRows` ("Mostrar mais").
- **Eventos numa lista só.** Os nomes dos eventos ficam em `lib/events.ts`, igual a `EVENT_TYPES` do servidor. Webhooks e Eventos usam essa lista; evento novo entra nos dois lugares.
- **Guia mora na documentação.** O painel mostra só o que é da conta (chaves, endereços) e linka o guia; não repete passo a passo.
- **Movimento nos detalhes:** um marcador rosa desliza até o item ativo do menu (`Glide`, na lateral e na barra de baixo), os números dos cards rolam como odômetro, o título da tela entra em foco, seta de menu gira ao abrir, ícone ativo da barra dá um pulinho, o ícone do tema gira ao trocar, `<details>` abre com a seta girando.
- **Teste toda tela em 390px e 1280px** antes de dar como pronta, com o Chromium de processo único descrito em [`MOTION.md`](./MOTION.md#testar-movimento-sem-matar-o-celular-signal-9) (nunca `vite dev` + navegador juntos: o Android mata a sessão com signal 9).
- **Ícones: Solar** (480 Design, CC BY 4.0), não Lucide/Feather/Heroicons, que todo painel usa. Traço "Linear" de 1,5 com cantos redondos em todo lugar; no item ativo do menu o mesmo ícone vira "Bold Duotone" (preenchido em duas opacidades, em rosa). `components/icons.tsx` é gerado por `node design/icons/build.mjs` (o mapa nome → Solar fica lá); nunca desenhar ícone à mão nem misturar outra biblioteca. Exceções feitas à mão: Pix e GitHub, marcas oficiais.
- **Ícone do Pix** é o símbolo oficial (losango de quatro peças, preenchido), sempre em `#32bcad` ao lado do texto "Pix".

## Páginas de erro

- **Mesma moldura para 404, erro e versão nova** (`pages/NotFound.tsx`): logo, um selo pequeno (`404`, `Erro`, `Nova versão`), título curto, uma frase do que aconteceu e para onde ir. Nunca redirecionar em silêncio para a página inicial.
- **404 mostra o endereço pedido** e oferece o caminho certo: início e documentação no site; no painel, a tela de 404 fica dentro do menu (`PanelNotFound`), então a saída está ali.
- **Erro inesperado** (`ErrorBoundary`) diz que nada se perdeu e mostra o código para o suporte. Se for arquivo antigo depois de um deploy, diz "A Sarah foi atualizada" e pede para recarregar.
- **Docs:** 404 sugere as páginas com nome parecido com o que foi digitado.
- **Carregando:** o símbolo respirando (`Boot`), igual antes e depois do JavaScript. Nada de spinner genérico em tela cheia.

## Texto

- **Português simples, falando com você.** Frases curtas, sem jargão: "Cai na sua conta", e não "valor líquido". "Se uma conta cair, a venda passa pela outra", e não "failover".
- **A marca é a Sarah.** Use o feminino em textos da interface: “pela Sarah”, “da Sarah”, “na Sarah”. Mercado Pago, Asaas, Efí e Stripe são *contas que você conecta*.
- **Botões começam com verbo:** "Conectar conta", "Criar cobrança".
- **Não dizer o óbvio.** Nada de frase que repete o que a tela já mostra ou que a pessoa não precisa saber para agir: "Só pedimos seu nome, foto e e-mail" no login, "Esta tela muda assim que o banco aprovar" no Pix, "Use sua conta do GitHub" ao lado do botão do GitHub (todos retirados em out/2026). Se a frase sair e nada se perder, ela sai.
- **Nunca citar uma conta como se fosse a única.** Lista de contas que fazem algo vem do código (`useProvidersWith` em `lib/accounts.ts`, que lê `capabilities`), ou a página aponta para a tabela "O que cada conta faz" das docs. Nada de "funciona em Pagar.me, Asaas e Woovi" digitado à mão: ficou desatualizado quando outras contas ganharam subcontas. `npm run docs:check` confere a tabela das docs com o código.
- **Erros dizem o que fazer:** "O Asaas precisa do CPF ou CNPJ do cliente."
- **Sem jargão de integração no site.** A página inicial fala de cobrar, receber e economizar. Código, API, MCP e nomes de assistentes de IA ficam na documentação e na tela de desenvolvedores.
- **Nunca mostrar SDK, biblioteca ou recurso que não existe.** A Sarah é uma API HTTP e um servidor MCP. Exemplos usam `curl` ou JSON.

## Site

Ordem da página inicial: título, frase e botões (alinhados à esquerda) → **placar de taxas** (`HeroBoard`: a venda à esquerda, uma coluna por conta com a taxa que ela cobraria; os números rolam e o marcador rosa vai para a mais barata) → logos das contas → parágrafo em dois tons + três promessas com um número grande cada → números da Sarah (só vendas reais; some sem venda) → **quatro capítulos** (Roteamento, Sem queda, Pix Automático, Conferência), cada um com o texto de um lado e a cena do outro, alternando os lados → como funciona (tutorial de 3 passos) → **planos** (três colunas separadas por linha, preço do software separado das tarifas das contas, link para `/precos`) → calculadora → como cobrar → segurança → perguntas → fechamento → rodapé em colunas. A página `/precos` repete a fonte real de `shared/plans.ts`, compara recursos e não inventa desconto anual: o anual é o mensal × 12. Referências e o porquê em `RESEARCH.md` ("Quarta rodada").

- **Cena é tipografia na página, não painel falso nem fluxograma.** O dono recusou as janelas do painel em miniatura e depois os desenhos de caixas ligadas por fios (out/2026). Cada recurso é composto como texto: placar, lista de regras, rastro em milissegundos, calendário, extrato (`landing/Scenes.tsx`), com as logos reais das contas, linhas finas e um marcador rosa. Regras em `MOTION.md`.
- **HTML e CSS, não SVG:** as cenas usam o mesmo texto e grid do site, então quebram linha e trocam de layout no celular sozinhas (colunas viram linhas). Nenhum texto abaixo de 11px em 390px.
- **Nada de miniatura de tela:** sem menu lateral, barra de título, KPIs ou lista de pagamentos imitando o painel no site.
- **Linhas finas no lugar de caixas:** promessas, "Como cobrar" e "Segurança" são colunas separadas por 1px, sem card e sem ícone em quadrado cinza.
- **Classes das cenas têm prefixo curto próprio** (`sc-` comum, `hb-`, `rl-`, `tr-`, `pa-`, `rc-`, `st-`) e as do site `site-`. `.health`, `.log`, `.rules` já existem no painel e quebraram a cena na primeira versão.
- **A página existe antes do JavaScript.** A landing é renderizada no build (`src/prerender.tsx`) e o navegador só hidrata. Nada pode diferir entre o servidor e o primeiro render do cliente: `localStorage`, `matchMedia` e o tema são lidos em `useEffect`, e portais (toasts) entram depois da montagem.
- **SEO:** título e descrição em `index.html` e `App.tsx` (`SITE_TITLE`), `canonical`, imagem `og.png` (1200×630), `apple-touch-icon.png`, JSON-LD e `sitemap.xml`/`robots.txt` gerados no build com o domínio real. Painel, pagamento, convite e OAuth são `noindex`.

- Um título por seção, curto. Rótulo pequeno em cinza acima (`kicker`), nunca colorido.
- Nada de selo "Novo" sobre o título nem lista de benefícios com ✓ embaixo dos botões.
- Números da simulação vêm das taxas públicas reais das contas (`landing/sim.ts`).

## Documentação

- **Duas abas:** Guias (como fazer) e Referência da API (rotas e campos). A barra lateral mostra só a aba atual.
- **Referência:** visão geral (endereço, autenticação, centavos, idempotência, paginação) → um recurso por página → erros.
- **Toda página:** breadcrumb, botão "Copiar página" (Markdown), sumário à direita, anterior/próximo dentro da aba.
- **Exemplos usam o endereço real.** No Markdown, escreva `https://SEU-DOMINIO`; a página troca pelo endereço da Sarah que a pessoa usa.
- **A Sarah é um serviço.** A documentação não fala de hospedar, instalar ou configurar servidor.

## Contas (provedores)

Regras que valem para toda conta, inclusive as que entrarem depois. O código está em `server/providers/`.

- **Cada conta declara o que faz** em `capabilities`: Pix Automático, contestações, resposta de contestação (`disputeEvidence`, com as regras de texto e links), como trata MED quando não avisa pela API (`disputesNote`), parcelas máximas e os dados do cliente que ela exige (`requires`). Conta que só informa MED quando perguntada (Efí) implementa `listDisputes`. O painel e as regras leem daí; nada de `if (provider === ...)` espalhado.
- **Faltou dado, pula a conta.** Se a conta exige e-mail, celular, CPF/CNPJ ou endereço e a venda não tem, ela é pulada (`skipped` no histórico) e a venda segue para a próxima. O formulário marca como obrigatório o que todas as contas pedem e explica o que só algumas pedem.
- **Erro tem código.** Todo erro de conta vira um `FailureCode` (`card_declined`, `missing_document`, `invalid_credentials`...) com uma frase em português que diz o que fazer (`FAILURE_MESSAGE`). A mensagem original da conta vai junto, entre parênteses.
- **Quando tentar a próxima:** fora do ar, lenta, limite de uso ou chaves quebradas → próxima conta. Problema na venda (cartão recusado, CPF inválido) → para, porque outra conta recusaria igual.
- **Aviso não é confiável sozinho.** Todo webhook é conferido (assinatura quando a conta assina; senão, buscando de novo na API da conta) antes de mudar qualquer coisa.
- **Metadata e IP.** Se a conta tem onde guardar dados extras, o `metadata` da cobrança vai junto (limites: 50 chaves, 40 letras na chave, 500 no valor). O IP do comprador vem de `customer.ip`; sem ele, do IP de quem chamou a API. Toda conta que usa IP no antifraude recebe esse valor. A tabela de onde cada conta guarda fica em `payments.md`.
- **Conta nova** precisa de: logo oficial em uma cor (`public/logos`), linha em `PROVIDERS` (`ui/brand.tsx`), ajuda de webhook em `Connections.tsx`, seção em `connections.md` e linha na tabela "O que cada conta faz".
