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

