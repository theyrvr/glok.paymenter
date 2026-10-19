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
| **O produto numa janela grande logo abaixo do título**, com barra lateral e tudo, cortada pela borda direita da tela | Linear (app aberto sob o título), Stripe, Ramp | Foi `HeroScene` (a tela Pagamentos encolhida); o dono rejeitou e virou `HeroFigure`, desenho de traço do roteamento (ver "Terceira rodada") |
| **Título entra em foco** (desfoque → nítido), uma vez | Linear | `focus-in` em CSS puro, roda sem JavaScript |
| **Princípios em três colunas com linha fina entre elas e um desenho de traço** em cima | Linear ("Purpose-built / Powered by agents / Designed for speed") | `.promises` com desenhos da mesma grade da logo (`Art.tsx`) |
| **Capítulo = título à esquerda, parágrafo à direita, depois uma composição grande** com duas telas | Linear ("Intake and integrations", "Planning and monitoring") | `.chapter`: texto + desenho de traço lado a lado, alternando |
| Lista com ícone de contorno num círculo e linha fina entre itens | Wise, Revolut | "Como cobrar" e "Segurança" sem caixas, só colunas com linhas finas |
| Seção de segurança explícita ("Disappoint thieves", "O porto seguro do seu dinheiro") | Wise, Revolut, Cash App, Monzo | Seção **Segurança** com quatro fatos verificáveis no código |
| Fechamento com frase em dois tons e botões ao lado | Linear ("Built for the future. Available today.") | `.final` |
| Rodapé com colunas (Produto, Recursos, Empresa, Legal) | Linear, Mercury, Stripe, Wise | `.foot-cols` |
| Prévia social grande (imagem 1200×630) | todos | `public/og.png` com a marca |

O que **não** trouxemos: foto de pessoas/estilo de vida (Wise, Monzo, Mercury), paisagem atrás do título (Mercury), título serifado com brilho (Resend), banner de cookies, cartões 3D girando (Revolut, Nubank). Nossas cenas continuam sendo a interface, sem fundo decorado.

## Terceira rodada (19/10/2026): desenho no lugar de painel encolhido

O dono achou as simulações (janelas do painel em miniatura) horríveis e pediu representações como as das referências. Linear explica princípios e recursos com desenhos de traço; Stripe com diagramas de fluxo (nós, linhas, um caminho destacado). Ficamos com isso: `landing/Figures.tsx`, na grade da logo, com as logos reais das contas como nós e um caminho rosa que se desenha. Painel encolhido fica ilegível no celular e parece print falso.
