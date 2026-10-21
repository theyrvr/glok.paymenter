# Pesquisa: sites e documentação de referência

Outubro de 2026. Olhamos Stripe, Vercel, Linear e Resend (sites e docs), com screenshots de página inteira. No rebranding para SuyPay (19/10/2026) olhamos também os sites das contas que conectamos e a MagnusPay, para cor, logo e movimento. A ideia não é copiar nenhum deles, e sim entender **por que** eles funcionam e aplicar isso do nosso jeito. As regras que saíram daqui estão em [`DESIGN.md`](./DESIGN.md), [`LOGO.md`](./LOGO.md) e [`MOTION.md`](./MOTION.md).

## Sites

### O que se repete

| Padrão | Onde aparece | O que tiramos |
|---|---|---|
| O produto é o herói. A primeira dobra mostra a interface de verdade, grande, logo abaixo do título | Linear (issue aberta com o agente "pensando"), Stripe (checkout, uso de tokens, lista de contas) | O hero da SuyPay é um painel que funciona sozinho, não uma ilustração |
| A interface se mexe sozinha | Linear (agente digitando), Stripe (gráficos e checkout animados), Vercel (chat do Notion) | Ninguém precisa clicar para entender. Animação mostra o produto trabalhando |
| Logos de clientes e parceiros em **uma cor só**, sem quadro, em linha | Vercel, Linear (brancos sobre preto) | Logos das contas em monocromático, na cor do texto |
| Título curto e afirmativo + parágrafo de "manifesto" em dois tons (branco, depois cinza) | Linear ("A new species of product tool. *Purpose-built for…*"), Stripe | Usamos um parágrafo assim logo depois do hero |
| Cada recurso = título, uma ou duas frases, e uma cena da interface | Linear, Vercel | Grade 2×2 de recursos, cada um com uma cena animada |
| Prova com números concretos | Stripe (US$ 1,9 tri, 99,999%), Vercel (Zapier 100 mi visitas) | Os números da SuyPay aparecem dentro da simulação (economia em taxas, cobranças) |
| Fundo liso. Cor e movimento ficam no produto, não atrás dele | Linear, Vercel | Sem blobs, grade ou gradiente de fundo |
| Pouca coisa por seção, muito respiro, divisórias finas | Todos | Seções separadas por uma linha de 1px |

### O que eles **não** fazem

- Não há selo "Novo" no topo disputando com o título (só o Linear tem, e é discreto e ao lado).
- Não há lista de três benefícios com ✓ logo abaixo dos botões.
- Não há gradiente no texto do título.
- Não há glow que segue o mouse nem bolhas desfocadas no fundo.
- Logos não ficam dentro de quadrados brancos.

### Movimento

- Animação conta uma história curta e se repete: chega uma venda, ela é paga, uma conta cai, a venda desvia.
- Ritmo calmo (1 a 3 segundos por passo). Nada pisca nem gira sem motivo.
- Para quando sai da tela e não roda com "reduzir movimento". O quadro parado também precisa fazer sentido.
- Quando a pessoa interage (por exemplo, escolhe uma aba de código), a animação automática daquele bloco para.

## Documentação

### Estrutura

| | Stripe | Vercel | Resend |
|---|---|---|---|
| Topo | busca, abas por área | busca, produto | abas **Documentation / Guides / API Reference** |
| Início | "comece aqui" + navegar por produto | três tarefas com código (deploy, agente, modelo) | introdução + cards de quickstart + explorar |
| Barra lateral | grupos por produto | grupos por tarefa | Get started / Learn / Resources |
| Referência da API | separada, intro (URL base, auth, erros, idempotência, paginação) e depois recurso por recurso | separada | aba própria |
| Página | breadcrumb, sumário à direita, anterior/próximo | sumário à direita | breadcrumb, **copiar página**, sumário, "ajudou?", próximo |

### O que tiramos

1. **Duas abas no topo: Guias e Referência da API.** Guia é "como faço X". Referência é "qual é a rota e o campo". Misturar os dois deixa os dois piores.
2. **A barra lateral mostra só a aba atual.** Menos itens, mais fácil de achar.
3. **Referência começa pela visão geral** (endereço, autenticação, valores em centavos, idempotência, paginação) e depois vai recurso por recurso: Cobranças, Contas e regras, Avisos e relatórios, Erros.
4. **Anterior/próximo dentro da mesma aba**, para ler em ordem.
5. **Copiar página em Markdown**, para colar num assistente de IA. Vercel e Resend fazem isso; quem integra hoje usa IA.
6. **Endereços reais nos exemplos.** As docs mostram o endereço da SuyPay que a pessoa está usando, nunca `SEU-DOMINIO`.
7. **Nada de hospedagem própria.** A SuyPay é um serviço. A documentação fala de como usar, não de como instalar.
8. **Verbos HTTP coloridos** nas tabelas de rotas (GET, POST, PATCH, DELETE), como na Stripe.

## Rebranding SuyPay: as contas que conectamos

Abrimos a página inicial de cada conta num Chromium headless (um site por vez) e lemos as cores e fontes calculadas pelo navegador.

| Conta | Cor da marca | Fonte | Logo | Botão principal |
|---|---|---|---|---|
| Asaas | azul `#0038e5` | Geist | nome em maiúsculas | pílula azul, texto branco |
| Mercado Pago | azul `#3483fa` + amarelo `#ffe600` | Proxima Nova / Inter | símbolo (aperto de mãos) + nome | |
| Woovi | marinho `#133a6f` + menta `#3dffc0` | Geist | nome em minúsculas | menta com texto marinho, raio 8 |
| Efí | laranja `#f37021` + petróleo `#00809d` | Red Hat Display | nome em minúsculas, acento no "í" | petróleo, raio 8 |
| Pagar.me | verde `#00db00` sobre verde-escuro | Roobert / ABC Gravity | nome em minúsculas | verde-limão com texto escuro, raio 16 |
| Appmax | violeta `#9b6afa` sobre azul-noite | Inter | símbolo pequeno + nome em minúsculas | pílula com seta |
| Stripe | violeta `#533afd` | Söhne | nome em minúsculas | violeta, raio 4 |
| TriboPay | verde `#09c390` | Oakes | monograma "tp" + nome, "pay" em verde | pílula verde |
| Rivoo, InvictusPay, Inter | | | nome geométrico em minúsculas (Rivoo); símbolo de chifres (InvictusPay); laranja (Inter) | |

### Cores

- **Azul, verde, laranja e violeta já têm dono.** Uma marca nova numa dessas cores some na grade de logos do site (e parece uma das contas).
- **Rosa não aparece em nenhuma** conta nem nas referências (Stripe violeta, Linear índigo, Vercel e Resend preto e branco). Daí o **Rosa SuyPay** `#ff3d7f`.
- **Texto escuro sobre cor clara** funciona bem (Woovi menta + marinho, Pagar.me verde + escuro) e resolve o contraste do rosa vivo, que com branco fica em 3,4:1.

### Fontes

- **Geist está em todo lugar:** Asaas, Woovi, Vercel, e era a nossa. Trocamos pela **Onest**, geométrica e redonda como a logo, com números tabulares.

### Logos dos provedores

- **Minúsculas dominam:** Woovi, Efí, Pagar.me, Appmax, Stripe, Rivoo, TriboPay. Soa como produto e não como banco.
- **Símbolo vem da palavra:** "tp" da TriboPay, a marca da Appmax. Quando o símbolo é inventado (chifres da InvictusPay, aperto de mãos do Mercado Pago), ele precisa de muito mais tamanho para ser lido.
- **Construção geométrica** (Rivoo, Woovi): letras de traço único com curvas regulares leem bem em 16px e são fáceis de redesenhar.
- **"pay" em outra cor** (TriboPay e muitos gateways) é o clichê do setor.
- Daí as regras de [`LOGO.md`](./LOGO.md): minúsculas, uma grade, só retas e círculos, símbolo tirado da palavra, uma cor só no nome.

## Movimento: MagnusPay e big techs

A MagnusPay troca a página por um vídeo do YouTube quando detecta navegador automático (checa WebGL e devtools). Não burlamos: lemos o HTML que o servidor entrega e os CSS (`@keyframes`, `animation`, curvas). Stripe, Linear, Vercel e Resend vieram dos screenshots acima.

| O que a MagnusPay faz | Ficamos com | Deixamos de fora |
|---|---|---|
| Cards de produto com estados: "Venda Aprovada · R$ 149,90 · agora", boleto "Aguardando → PDF pronto → Webhook enviado ✓", cartão "Processando… R$ 297,00 · 3x", código 2FA "expira em 29s" | **Cena de produto com estados**, o tutorial em passos | |
| Contadores (0 → criptomoedas, redes) | Número que conta uma vez, só com dado real | |
| Entradas curtas com atraso escalonado (`fadeSlideIn` 400 ms, 50–250 ms de atraso) | Entrada de seção curta, uma vez | |
| Título letra por letra ("U m a t a x a") | | Leitor de tela lê letra por letra |
| Página toda com `opacity: 0` até o script animar (sem JS, tela preta) | | Conteúdo precisa existir sem a animação |
| Marquee de criptomoedas, moedas girando (`coin-spin`), ícones flutuando, `ping`/`pulse` infinitos, fundo de pontinhos | | Enfeite em loop |
| Curva com ultrapassagem `cubic-bezier(.34,1.56,.64,1)` | | Pulinho só com `--ease-emph` |

Das big techs: **Stripe** anima a interface de verdade (checkout, gráficos), mas põe gradiente atrás, que não usamos. **Linear** também mostra produto e começa com a primeira dobra escura até o JavaScript animar, o mesmo problema da MagnusPay. **Vercel** e **Resend** mexem pouco: título, prova e botão, com o movimento concentrado num bloco só. Nenhum dos quatro tem botão de pausa visível nas cenas; nós temos (WCAG 2.2.2).


## Segunda rodada (19/10/2026): fintechs, ferramentas e estúdios

O dono pediu para usar como referência: Stripe, Linear, Cash App, Revolut, Mercury, Ramp, Brex, Wise, Airwallex, Checkout.com, Adyen, Mollie, Paddle, Petal, Resend, Vercel, Raycast, Arc, Figma, Framer, Pitch, Spline, Rive, Cuberto, Lusion, Active Theory, Awwwards, Apple (iPhone), Nothing, Monzo, Qonto, Pleo, Nubank e Ledger.

Capturamos em Chromium de processo único (um site por vez, quadros a cada 900px de rolagem): **Linear, Resend, Mercury, Revolut, Wise, Monzo e Cash App** abriram. **Stripe, Ramp, Nubank e Raycast** derrubaram o navegador de processo único (WebGL/vídeo pesado); para eles, valeu o que já tínhamos estudado na primeira rodada. Os estúdios (Lusion, Active Theory, Cuberto, Spline, Rive) são WebGL/3D: servem de referência de acabamento, não de padrão para um produto de pagamento.

| Padrão | Onde | O que viramos |
|---|---|---|
| **O produto numa janela grande logo abaixo do título**, com barra lateral e tudo, cortada pela borda direita da tela | Linear (app aberto sob o título), Stripe, Ramp | Foi `HeroScene` (a tela Pagamentos encolhida), depois `HeroFigure` (fluxograma); hoje é `HeroBoard`, o placar de taxas (ver "Quarta rodada") |
| **Título entra em foco** (desfoque → nítido), uma vez | Linear | `focus-in` em CSS puro, roda sem JavaScript |
| **Princípios em três colunas com linha fina entre elas e um desenho de traço** em cima | Linear ("Purpose-built / Powered by agents / Designed for speed") | `.promises`, hoje com um número grande no lugar do desenho (ver "Quarta rodada") |
| **Capítulo = título à esquerda, parágrafo à direita, depois uma composição grande** com duas telas | Linear ("Intake and integrations", "Planning and monitoring") | `.chapter`: texto + cena tipográfica lado a lado, alternando |
| Lista com ícone de contorno num círculo e linha fina entre itens | Wise, Revolut | "Como cobrar" e "Segurança" sem caixas, só colunas com linhas finas |
| Seção de segurança explícita ("Disappoint thieves", "O porto seguro do seu dinheiro") | Wise, Revolut, Cash App, Monzo | Seção **Segurança** com quatro fatos verificáveis no código |
| Fechamento com frase em dois tons e botões ao lado | Linear ("Built for the future. Available today.") | `.final` |
| Rodapé com colunas (Produto, Recursos, Empresa, Legal) | Linear, Mercury, Stripe, Wise | `.foot-cols` |
| Prévia social grande (imagem 1200×630) | todos | `public/og.png` com a marca |

O que **não** trouxemos: foto de pessoas/estilo de vida (Wise, Monzo, Mercury), paisagem atrás do título (Mercury), título serifado com brilho (Resend), banner de cookies, cartões 3D girando (Revolut, Nubank). Nossas cenas continuam sendo a interface, sem fundo decorado.

## Terceira rodada (19/10/2026): desenho no lugar de painel encolhido

O dono achou as simulações (janelas do painel em miniatura) horríveis e pediu representações como as das referências. Linear explica princípios e recursos com desenhos de traço; Stripe com diagramas de fluxo (nós, linhas, um caminho destacado). Ficamos com isso: `landing/Figures.tsx`, na grade da logo, com as logos reais das contas como nós e um caminho rosa que se desenha. Painel encolhido fica ilegível no celular e parece print falso.

Substituído na quarta rodada: o dono achou que os fluxos repetiam a mesma ideia em todas as cenas e não combinavam com o site.

## Quarta rodada (19/10/2026): 80 sites e movimento tipográfico

O dono mandou 80 endereços (fintechs, ferramentas, Apple/Nothing/Teenage Engineering, estúdios e o Awwwards) e pediu para trocar totalmente as animações, sem os fluxos repetidos. Como lemos: o HTML de cada página baixado com `curl`, **um por vez** (o celular mata processos em paralelo), procurando bibliotecas (GSAP, Lenis, Lottie, Rive, Framer, Spline), `<video>`, `<canvas>`, `@keyframes`, `animation-timeline`, títulos e seções. 77 responderam; Revolut devolveu a tela "security check" (403) e Petal, Monopo Tokyo, Hello-Monday (o com hífen), ManvsMachine, Future Deluxe e Immersive Garden (o `.com`) não responderam. O que roda só com WebGL ou rolagem não aparece no HTML; para esses, vale o que a página entrega sem script.

### O que vimos, por grupo

| Grupo | Sites | O que fazem com movimento |
|---|---|---|
| Pagamentos | Stripe, Checkout.com, Adyen, Mollie, Paddle | Checkout.com troca palavras no título ("where the world / checks out", `hh-fade` e `hh-move`). Mollie gira o substantivo ("every payment") e enche uma barra de progresso nas abas (`mollie-progress-animation-fill`). Adyen e Mollie usam vídeo curto (11 e 8 `<video>`). Stripe mostra produto de verdade no tamanho real e números de escala |
| Bancos e despesas | Mercury, Ramp, Brex, Wise, Airwallex, Monzo, Qonto, Pleo, Nubank, Cash App, Ledger | Número como título: Ramp ("85,000", "3.2x"), Cash App ("59 million+", "9.9m+", "4.5★"), Mercury ("$650M"). Wise põe a ferramenta (conversor) no topo. Mercury usa GSAP com rolagem, calmo. Monzo e Pleo usam muito vídeo (26 e 16). Nubank esconde título com `opacity:0` até o script |
| Ferramentas | Linear, Vercel, Resend, Raycast, Arc, Figma, Framer, Pitch, Spline, Rive | Linear anima ícones em matriz de pontos com opacidade em degraus (`grid-dot-*-agent`, `-pong`, `-upDown`): movimento discreto, não fluido. Raycast e Linear: frases curtas como seção. Pitch quebra o título em letras soltas (o `h1` lê "C r e a t e…") |
| Hardware | Apple (iPhone, AirPods Pro, Vision Pro, MacBook Pro), Nothing, Teenage Engineering | Apple: "Get the highlights", número grande e uma frase; vídeo preso à rolagem (13 a 26 vídeos por página). Nothing: matriz de pontos como identidade. Teenage Engineering: rótulos minúsculos em mono, precisão de manual |
| Estúdios 3D | Lusion, Active Theory, Bruno Simon, Three.js Journey, Unseen, Dogstudio, 14islands, Immersive Garden, Zajno, Resn, The Boat | Canvas/WebGL; vários entregam HTML quase vazio (Active Theory 1,5 KB, Resn 4 KB, Zajno 5 KB): sem script não há página |
| Estúdios de interface | Cuberto, Locomotive, Makemepulse, Monopo, Obys, Hello Monday, Stink, Basic/Dept, Instrument, Build in Amsterdam, Rejouice, OddCommon, Dgrees, Daybreak, Hello-World, Ackee | Rolagem suave própria (Lenis/Locomotive em Cuberto, Makemepulse, Monopo, Locomotive, Dgrees), tela de carregamento (`preloaderAppear`, `splash-on`, `light-veil-reveal`), cursor customizado, faixas rolando |
| Editorial e motion | Pentagram, Collins, Buck, Giant Ant, Ordinary Folk, Anton & Irene, Awwwards | Tipografia grande, grade de linhas finas, vídeo como miniatura. Collins: uma frase ("Rewrite your worth.") e quase nenhum movimento de interface |

### O que trouxemos

- **Número como protagonista** (Apple, Ramp, Cash App): as promessas viraram três números grandes; a cena do topo é um placar de taxas.
- **Palavra que troca no lugar** (Checkout.com, Mollie): a venda e a conta escolhida mudam com `Swap`.
- **Número que rola** (odômetro): taxas, total do Pix Automático, relógio da conferência.
- **Um marcador que desliza entre lugares fixos** (abas do Stripe e do Linear): a coluna mais barata, a regra lida, o mês, a linha conferida.
- **Passo em degrau** (matriz do Linear e da Nothing): regras e linhas do extrato são lidas uma por batida.
- **Rótulo mono pequeno** (Teenage Engineering): a linha "Simulação · …" em cima de cada cena.
- **Produto de verdade no tamanho real** (Stripe, Wise): o link `checkout.suypay.com/…` se digita no passo "Cobre".

### O que deixamos de fora

WebGL e 3D (pesa no celular, não explica taxa), rolagem sequestrada (Lenis), tela de carregamento, página escondida até o script, cursor customizado, faixas rolando, título letra por letra, vídeo como explicação. Detalhes e motivos em `MOTION.md`.



## Quinta rodada (21/10/2026): vídeo de referência e Atlas Motion

O dono mandou um vídeo (1716571126359.mp4, 67 s, um site de NFT com capítulos) e pediu "atlasmontion.com", que não existe; o site certo é **atlasmotion.com** (Atlas Motion Systems, motores para drones). Estudado em quadros (ffmpeg, 1 por segundo) e no navegador sem WebGL (ele derruba o Chromium de processo único).

**Vídeo.** Navegação lateral fixa com um ícone por capítulo e o atual aceso; rótulo "CHAPTER 01: …" acima de cada título; títulos que saem de trás de uma linha (a segunda linha aparece cortada pela borda enquanto sobe); uma ideia por tela. Fica de fora: fundos 3D, brilho, hexágonos, moedas e avatares voando, túnel de luz (tudo na lista "O que não fazemos").

**Atlas.** Tela de entrada com a marca se abrindo (não fazemos tela de carregamento); rótulos descobertos por uma faixa sólida que passa por cima; linhas finas do cabeçalho que se desenham; imagens que crescem de uma borda; quadros com cantos marcados por tiques; títulos grandes no rodapé. CSS com `cubic-bezier(.22,1,.36,1)` e `(.76,0,.24,1)` e transições curtas (120 a 520 ms).

**O que entrou:** subida por máscara (todo `h1`, títulos de seção), faixa nos rótulos, bloco que sobe pela borda, trilho de capítulos na landing, linha de leitura. Regras em MOTION.md, "Linha: a segunda rodada".
