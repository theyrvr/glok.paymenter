# Regras de movimento: cenas, prévias e tutoriais

Como a SuyPay usa animação no site, no painel, no checkout e nas docs. **É um conceito só:** as mesmas peças (`ui/motion.tsx`) em todo lugar. Referências: MagnusPay, Stripe, Linear, Vercel e Resend (primeira rodada), os sites das contas que conectamos e, em 19/10/2026, uma lista de 80 fintechs, ferramentas, marcas de hardware e estúdios (detalhes em [`RESEARCH.md`](./RESEARCH.md#quarta-rodada-19102026-80-sites-e-movimento-tipográfico)). Tokens de tempo e curva em [`tokens.css`](./tokens.css).

## Princípio

**Animação mostra o produto trabalhando, com os números de verdade.** Se o movimento não ensina o que a SuyPay faz (escolher a conta, desviar de queda, conferir, cobrar sozinho), ele não entra. Enfeite em loop não ensina nada e cansa.

**O movimento mora na tipografia, não num desenho à parte.** Quem explica a SuyPay são números e palavras que mudam no lugar: a taxa de cada conta, o tempo até o pago, o mês que se pagou sozinho. A cena é composta na página, com as mesmas linhas finas, fontes e espaçamentos do resto do site, e não numa moldura com caixas.

## Histórico: o que já foi recusado (não volte)

| Versão | O que era | Por que saiu |
|---|---|---|
| 1 | Barras e números soltos em caixinhas | Não mostra o produto, parece enfeite |
| 2 | Painel encolhido numa janela (menu, KPIs, lista) | Ilegível pequeno, parece print falso; o dono achou horrível |
| 3 | Fluxograma de traço: caixas com logos ligadas por fios, caminho rosa se desenhando com brilho de pavio, anel saindo do nó | Repetido demais (toda cena era o mesmo fluxo), não combinava com o site; o dono pediu para mudar tudo |

Nada de caixa ligada a caixa por linha, nada de "caminho" percorrendo um diagrama, nada de moldura com fundo em volta da cena.

## Vocabulário: quatro movimentos, nada além

Toda cena do site é feita só com estas peças (`landing/motion.tsx`). Se uma ideia não cabe nelas, ela não é cena: vira texto.

| Peça | O que faz | Onde vimos | Código |
|---|---|---|---|
| **Rolo** | Cada dígito é uma fita 0–9 que desliza até o valor novo, como um odômetro. Casa decimal nova cresce no lugar, a unidade gira primeiro | Ramp e Cash App (números como título), Apple ("Get the highlights") | `<Roll value={money(x)} slots={5} />` |
| **Troca** | A palavra velha sai para cima, a nova sobe de baixo com um desfoque curto | Checkout.com ("where the world checks out", `hh-fade`/`hh-move`), Mollie ("every payment") | `<Swap k={id}>texto</Swap>` |
| **Marcador** | Um único traço rosa de 2px que desliza entre lugares fixos (a coluna escolhida, a regra lida, o mês atual, a linha conferida). Os lugares nunca se mexem; só o marcador | abas do Stripe e do Linear | `<i className="sc-mark" />` com `--i` (ou `--x`/`--y`); em menus, `<Glide selector=".active" />` |
| **Passo** | O estado muda num compasso fixo (`useTicker(ms)`), um item por batida, como um relógio ou a matriz de pontos do Linear e da Nothing | Linear (`grid-dot-*`, opacidade em degraus), Nothing, Teenage Engineering | `const [ref, tick] = useTicker(ms)` |

Mais duas coisas pequenas, só onde o dado é tempo: **barra que cresce na proporção real** (o rastro do "Sem queda", 2,5× mais lento para o olho acompanhar) e **contador em CSS** (`@property --ms`, `counter()`), que sem suporte só mostra o valor final.

## As cenas

| Cena | Uma frase | Peças |
|---|---|---|
| Topo · `HeroBoard` | A mesma venda custa diferente em cada conta; a SuyPay cobra pela mais barata | Troca (a venda), Rolo (as quatro taxas e quanto economizou), Marcador (sobre a coluna mais barata) |
| Roteamento · `RoutingScene` | A venda lê as regras em ordem; a primeira que combina escolhe a conta | Passo (uma regra por batida), Marcador (desce), Troca (a venda) |
| Sem queda · `FailoverScene` | O Mercado Pago responde com erro; a mesma venda sai pelo Asaas e está paga em 410 ms | Barra proporcional ao tempo, contador de ms |
| Pix Automático · `PixAutoScene` | Autorizou uma vez em agosto; cada mês se paga sozinho | Passo (um mês por batida), Marcador (anda no calendário), Rolo (total recebido) |
| Conferência · `ReconcileScene` | Às 4h cada venda é comparada com a conta; a diferente é corrigida no lugar | Passo (uma linha por batida), Marcador, Rolo (relógio e contagem), Troca ("Em aberto" → "Pago") |
| Promessas | Três números grandes: contas, menor taxa, descanso da conta que falha | Nenhum movimento além da entrada ao rolar |
| Como funciona | Conectar, cobrar (o link `checkout.suypay.com/…` se digita), acompanhar | Troca, digitação em `steps()`, Rolo, barra |

## Regras da cena

- **Composta na página, sem moldura.** Em cima, uma linha em mono e maiúsculas pequenas dizendo o que é ("Simulação · tarifas públicas de cada conta"); embaixo dela, uma linha fina; a cena; outra linha fina. Sem fundo, sem borda arredondada, sem sombra (`Scene` em `motion.tsx`).
- **Lugares fixos, conteúdo que muda.** Colunas, linhas e meses ficam parados; o olho não precisa caçar nada. Mudam os números, as palavras e o marcador.
- **Um marcador por cena, em rosa.** O resto é cinza e texto. O que foi escolhido acende para `--text`; o que perdeu fica em `--text-4`. Verde só para "Pago", laranja (`--bad`) só para erro.
- **Uma ideia por cena, no máximo dois tempos.** Se precisar de mais de uma frase para explicar, divida ou corte.
- **Números verdadeiros:** taxas públicas das contas (`landing/sim.ts`), valores plausíveis, rótulo "Simulação" na linha de cima.
- **Ordem dentro da batida:** primeiro o dado novo entra (Troca, Rolo, com 35 a 70 ms de diferença entre colunas), depois de ~760 ms o marcador desliza e o escolhido acende. Quem lê vê a pergunta antes da resposta.
- **O quadro parado conta a história inteira.** É o tick 0: aparece na página pré-renderizada e antes de a cena entrar na tela. Todo movimento é transição a partir do estado atual, então o primeiro render nunca anima.
- **Troca no fim da linha.** Uma palavra que muda de largura no meio da frase empurra o resto e, durante o atraso, a velha fica por cima da seguinte. Ponha a parte que muda sozinha numa linha ou no fim (foi um bug real no topo).
- **Celular:** colunas viram linhas (o marcador passa de traço horizontal no topo para traço vertical à esquerda); o calendário fica em 6 × 2. Nada abaixo de 11px em 390px.
- **Ritmo:** batida de 760 ms (regras) a 3,8 s (venda inteira). Mais lento quanto mais texto muda.

## Outros movimentos

### Tutorial que roda sozinho

Um passo a passo com a lista de passos de um lado e a tela do passo do outro (`landing/Tutorial.tsx`, seção "Como funciona"). É a versão em movimento dos "3 passos".

- **Até 4 passos**, cada um com título de verbo ("Conecte suas contas") e uma frase.
- **Cada passo é uma cena de dois tempos** feita com o mesmo vocabulário (`StepConnect`, `StepCharge`, `StepTrack` em `Scenes.tsx`) e fica parado um tempo a mais para ser lido: preparação → tempo 1 → tempo 2 (`BEAT = 1800ms`, 3 batidas por passo). O palco é só uma linha fina em cima e embaixo, sem caixa.
- **Barra de progresso fina** no passo ativo, que enche durante o passo.
- **Clicar num passo pula para ele** (começa da primeira batida) e o autoplay segue dali. Nada para a animação.
- **Celular:** a lista vem em cima e a tela embaixo; o passo ativo abre a frase, os outros mostram só o título.

### Microinteração

Resposta a algo que a pessoa fez: botão afunda, check aparece, ícone ativo dá um pulinho, linha nova acende (`useFreshRows`). Curta (140 a 420 ms), uma vez, nunca em loop.

### Entrada de seção

Bloco que aparece ao entrar na tela (`enter`: sobe 10px e aparece). Uma vez só, até 900 ms.

- **O conteúdo existe sem a animação.** A MagnusPay sem JavaScript é uma tela preta: tudo começa com `opacity: 0` e só aparece quando o script anima. A primeira tela do Linear também. Aqui, a animação só pode partir de um estado visível ou usar `animation-fill-mode: both` em CSS puro, que roda mesmo sem JavaScript.
- **Nunca título letra por letra.** A MagnusPay quebra "Uma taxa. Zero surpresas." em spans de uma letra: leitor de tela e busca leem "U m a t a x a". Se um dia animar palavras, o título inteiro fica num `aria-label` e os pedaços com `aria-hidden`.

- **Título entra em foco** (`focus-in`: desfoque de 10px → nítido, 900 ms), só no topo. CSS puro com `animation-fill-mode: both`, roda sem JavaScript e na página pré-renderizada.
- **Ao rolar:** `.reveal` usa animação ligada à rolagem (`animation-timeline: view()`), em CSS puro. Navegador sem suporte mostra tudo parado; nunca esconder com JavaScript.

### Número que conta

Números reais são **Rolo** também (`RollNumber`, que o `CountUp` reexporta): aparecem em zeros com o mesmo formato ("R$ 00.000,00") e rolam até o valor; quando o valor muda ao vivo, rolam de novo. O texto puro fica num `.sr-only` para o leitor de tela. Só com números reais (seção "Números da SuyPay" some enquanto não houver venda real).

## Acessibilidade (obrigatório)

- **Sem botão de pausa e sem desligar com "reduzir movimento".** Decisão do dono (19/10/2026): as animações fazem parte do produto e rodam sempre. Não traga de volta `ScenePause` nem `@media (prefers-reduced-motion)`. (Isso deixa de seguir o WCAG 2.2.2; foi escolha consciente.)
- **Fora da tela ou aba escondida, para.** `useTicker` escuta `IntersectionObserver` e `visibilitychange`.
- **Clicou, pulou.** Clicar num passo leva a cena até ele e ela continua andando.
- **Nada pisca mais de 3 vezes por segundo.** Nada de pulso infinito para chamar atenção.
- **Cenas não roubam foco** nem anunciam cada troca (`aria-live="off"`).

## O que não fazemos

| Não | Onde vimos | Por quê |
|---|---|---|
| Faixa rolando sem fim (marquee) | MagnusPay (criptomoedas), Appmax (faixa "Migre e venda mais") | Não ensina nada, não dá para ler, não para |
| Moedas girando, ícones flutuando, ping infinito | MagnusPay (`coin-spin`, `crypto-float`, `ping`) | Enfeite em loop |
| Fundo de pontinhos, brilho, blobs | MagnusPay (`--hero-dot`), Stripe (gradiente) | Cor e movimento ficam no produto, não atrás dele |
| Página escondida até o script animar | MagnusPay, Linear | Tela preta sem JS, conexão lenta ou robô de busca |
| Título letra por letra | MagnusPay, Pitch (o `h1` vira "C r e a t e s l i d e s") | Acessibilidade e SEO |
| Fluxograma (caixas, fios, caminho que se desenha, anel no nó) | terceira versão da nossa landing | Toda cena virava o mesmo fluxo; não combinava com o site |
| WebGL/3D decorativo, cartão girando, cursor que vira bolha | Lusion, Active Theory, Bruno Simon, Cuberto, Revolut, Nubank | Pesa, derruba celular fraco e não ensina o que a SuyPay faz |
| Página vazia sem JavaScript, tela de carregamento | Resn, Active Theory, Obys, Zajno (HTML de 1 a 8 KB), Locomotive (`preloaderAppear`) | Tela preta em conexão lenta e para robô de busca |
| Rolagem suave sequestrada (Lenis, Locomotive Scroll) | Cuberto, Makemepulse, Monopo, Locomotive, Immersive Garden, Dgrees | A rolagem deixa de ser a do sistema; enjoa e quebra âncoras |
| Rolagem sequestrada (scroll-jacking) | sites de produto em geral | A pessoa perde o controle da página |
| Vídeo com som, vídeo como única explicação | | Autoplay com som é bloqueado e irrita; vídeo não é traduzível nem pesquisável |
| Selo "Novo", "Novo · Cripto" | MagnusPay, Woovi | Disputa com o título |

## Tempos e curvas

| Token | Valor | Uso |
|---|---|---|
| `--t-fast` | 140 ms | hover, pressionar |
| `--t` | 220 ms | troca de estado, check |
| `--t-slow` | 420 ms | entrada de bloco, troca de passo |
| `--ease` | `cubic-bezier(.25,1,.5,1)` | saída, padrão |
| `--ease-emph` | `cubic-bezier(.05,.7,.1,1)` | ênfase (pop, linha nova) |
| batida de cena | 760 a 3800 ms | `useTicker(ms)` |
| Rolo | 760 ms, +35 ms por dígito | `.roll-d` |
| Troca | entra 520 ms, sai 360 ms | `.swap-in`, `.swap-out` |
| Marcador | 560 ms, depois de 760 ms | `.sc-mark` (`--md`) |
| batida de tutorial | 1800 ms | `Tutorial.tsx` |
| título em foco | 900 ms | `focus-in`, hero |

Sem `bounce` com ultrapassagem grande (a MagnusPay usa `cubic-bezier(.34,1.56,.64,1)`): no máximo o pulinho de `--ease-emph`.

## Painel, checkout e docs: o mesmo conceito

Fora da landing não há cena que roda sozinha (quem está trabalhando precisa de calma), mas tudo o que muda usa as mesmas peças:

| Onde | Peça | O quê |
|---|---|---|
| Menu lateral do painel e das docs | **Marcador** (`Glide`, eixo y) | Um traço rosa de 3px desliza até a página atual; o ícone ativo vira a versão preenchida (Solar Bold Duotone) |
| Barra de baixo no celular | **Marcador** (`Glide`, eixo x) | Traço rosa no topo da aba ativa |
| Teste / Real e todo `Segmented` | **Marcador** | O fundo do item escolhido desliza (`.seg-thumb`) |
| Sumário "Nesta página" das docs | **Marcador** | Desce junto com a leitura |
| Cards de números (Início), valor do pagamento, valor no checkout | **Rolo** (`RollNumber`) | Rola de zeros até o valor; rola de novo se o valor muda ao vivo |
| Situação do pagamento (lista, detalhe) | **Troca** (`Swap` dentro do `Status`) | A palavra velha sobe e sai, a nova entra |
| Prazo do Pix no checkout ("Vale por 28:04") | **Rolo** (`Roll`) | Os dígitos rolam a cada segundo; nos 2 últimos minutos ficam na cor de aviso |
| Título de cada tela do painel | **Subida** (`Rise`) | Palavra por palavra, saindo de trás da própria linha; o subtítulo vem logo depois |
| Comprovante no checkout | **Impressão** (`Receipt`) | O recibo sai linha por linha quando o pagamento acontece na tela |

### Tudo que aparece ou some (`ui/flow.ts`)

Nenhuma informação entra ou sai da tela de uma vez. Um único `MutationObserver` (ligado em `main.tsx`) cuida disso para o app inteiro, sem cada tela pedir:

- **Entrar**: o elemento abre da altura zero e aparece (320 ms, `--ease`); o que está embaixo desce junto, sem pulo. O espaçamento (`gap`) entra junto, não antes.
- **Sair**: uma cópia parada do elemento volta para o lugar dele e fecha do mesmo jeito (220 ms), depois some. Blocos grandes demais para fechar (mais de 240px sem eixo de altura) saem na hora: um bloco enorme ficando na tela parece travado.
- **Trocar** (o esqueleto vira a lista, um passo do checkout vira o próximo): o recipiente muda da altura antiga para a nova enquanto o conteúdo novo sobe com fade.
- **Onde vale**: filhos de `.stack`, `.card-body`, `.card-flush`, `.modal-body`, `.sheet-body`, `.field`, `.content`, do cartão do checkout e de qualquer `[data-flow]`; e, em qualquer lugar, avisos (`.notice`), mensagens de campo (`.field-msg`), erros do checkout e `[data-flow-item]`.
- **Fora**: o que já tem movimento próprio (`Swap`, `Roll`, toasts, popovers, camadas, `Glide`) e qualquer recipiente com `data-flow="off"`. A landing não usa essas classes: as cenas têm coreografia própria.
- Um erro de campo trocando pelo texto de ajuda é uma troca (cada um tem a sua `key` em `Field`), não um texto que muda no lugar.

Esqueletos: toda lista começa com `SkeletonRows` (linhas na altura das reais), nunca com o estado vazio. O checkout começa com o próprio formato (quem cobra, valor, as três formas) e os campos do cartão mostram esqueleto até o cofre avisar que estão prontos.

O "Pagamento confirmado" de tela inteira entra (marca cresce, check se desenha) e sai (some com a marca encolhendo) revelando o recibo, que entra com o ícone crescendo. Nada de textos que dizem o óbvio ("atualização automática", "aguardando pagamento"): a página muda sozinha, e é isso que mostra que ela está ouvindo.

Tutoriais das docs continuam texto, passos numerados e exemplos `curl`; imagens do painel, quando houver, são capturas paradas nos dois temas.

## Linha: a segunda rodada (21/10/2026)

O dono pediu para melhorar o movimento em todas as páginas usando um vídeo de referência (um site com capítulos, navegação lateral e títulos que saem de trás de uma linha) e o atlasmotion.com (Atlas Motion Systems: rótulos descobertos por uma faixa, linhas finas que se desenham, imagens que sobem por uma borda). O que entrou, traduzido para o nosso vocabulário (só tipografia e linhas finas, nada de 3D, brilho ou moedas voando, que o vídeo tem e nós não fazemos):

| Peça | O que faz | Onde | Código |
|---|---|---|---|
| **Subida** | O texto sai de trás de uma borda parada: ele sobe 105% da própria altura enquanto um recorte, fixo onde ele vai pousar, o descobre. Título longo sai palavra por palavra (38 ms entre palavras), então duas linhas saem como duas linhas | Todo `h1` de qualquer página (`:where(h1)`, fraco de propósito), títulos de seção da landing e das docs, títulos do painel e dos passos do checkout | `line-rise` (bloco), `<Rise text="…" view? />` (palavras; o título inteiro fica no `aria-label`) |
| **Faixa** | Uma barra da cor do texto cobre o rótulo da esquerda para a direita e sai pela direita, deixando o rótulo à vista (Atlas) | Rótulos curtos: `kicker` da landing e da marca, migalhas e seções das docs, "Cobrança de…" no checkout | `className="sweep"` (+ `on-view`) |
| **Bloco pela borda** | Figura ou bloco sobe 32px enquanto um recorte abre de baixo para cima | `.reveal` da landing | `block-rise` |
| **Trilho de capítulos** | À esquerda, em telas a partir de 1360px: um tique e um número por capítulo, o marcador rosa desliza até o capítulo na tela, o nome dele troca no lugar ao lado, e a linha do trilho enche com a rolagem | Landing | `landing/Rail.tsx` |
| **Linha de leitura** | 2px rosa no topo que cresce com a rolagem | Landing (quando não há trilho), docs | `<i className="read-line" />` |
| **Impressão** | O comprovante sai linha por linha, de cima para baixo: cada linha sobe da própria borda uma batida (70 ms) depois da de cima, numa só linha do tempo em CSS; o valor rola do zero quando a linha dele chega e as ações vêm por último. Recusadas em 21/10/2026: a impressora térmica de papel creme e a cabeça de impressão rosa que descia em passos ("quebrada e horrível") | Comprovante no checkout | `components/Receipt.tsx` |

Regras:

- **Só CSS.** Tudo roda na página pré-renderizada e sem JavaScript. Abaixo da dobra, `.on-view` usa `animation-timeline: view()`; navegador sem suporte toca na carga e termina no mesmo quadro parado.
- **Nada some de vez.** `line-rise` usa `backwards`: depois de pousar, o recorte sai, então nada fica cortado (sombra, foco, palavra longa).
- **Quem já tem entrada própria fica fora:** o valor do checkout (rola do zero), títulos com `Rise` (`.rise-title`).
- **Impressão:** imprime quando a página viu o pagamento acontecer e na primeira vez que o navegador abre aquele comprovante (o dono quer ver a geração); depois aparece pronto. As linhas escondidas guardam a altura, então nada embaixo pula.
- **Pagamento confirmado** (a tela cheia do checkout): só toca com a página visível. No celular o cliente paga no app do banco com o checkout em segundo plano; a tela espera ele voltar, senão tocava e acabava sem ninguém ver.

## Como construir uma cena nova

1. Escreva em uma frase o que ela mostra. Se não couber, simplifique.
2. Escolha quais das quatro peças ela usa (Rolo, Troca, Marcador, Passo). Se precisar de outra, a ideia está complicada.
3. Componha o quadro parado primeiro (tick 0) como texto e linhas finas na página e confira que ele sozinho explica.
4. Use `const [ref, tick] = useTicker<HTMLElement>(ms)` e embrulhe em `<Scene refEl={ref} meta="Simulação · …" label="…">` (já traz a linha de cima).
5. Os estados vêm do `tick`, nunca de `setTimeout` solto: assim sair da tela e esconder a aba param o compasso sem código extra. Classes da cena começam com um prefixo curto próprio (`hb-`, `rl-`, `tr-`, `pa-`, `rc-`, `st-`).
6. Teste: em 390 e 1280px, nos dois temas, e com `page.emulateMedia({ reducedMotion: 'reduce' })` para confirmar que continua andando.

## Testar movimento sem matar o celular (signal 9)

O Android mata a sessão inteira (signal 9) quando há processos demais. **Vale para tudo:** screenshot, estudo de site de referência, teste de cena.

- **Um processo por vez.** Nada de `vite dev` + Chromium juntos. Gere o build (`node ../../node_modules/vite/bin/vite.js build` dentro de `apps/web` ou `apps/docs`) e sirva `dist` com um servidor estático **dentro do mesmo script Node** que abre o navegador.
- **Chromium de processo único:** `playwright-core` com `--single-process --no-zygote --renderer-process-limit=1`. **Um navegador e uma página só**: troque tamanho com `setViewportSize` e endereço com `goto`. Fechar a página derruba o navegador nesse modo.
- **API simulada** com `page.route('**/api/**')`. Nunca o banco do `.env` para screenshot.
- **Movimento se testa em quadros:** duas capturas com 1,5 a 3 s de intervalo mostram se a cena anda; com `page.emulateMedia({ reducedMotion: 'reduce' })` ela tem que continuar andando.
- **Sites de referência:** um site por vez, cada um num lançamento novo do navegador, em sequência (`for` no shell, nunca em paralelo). Se o site bloquear navegador automático (a MagnusPay troca a página por um vídeo do YouTube quando detecta um), não burle: leia o HTML que o servidor entrega e os arquivos CSS (`@keyframes`, `animation`, `cubic-bezier`).
- `playwright-core` não fica no repositório: instale na pasta temporária da sessão.
- **Auditoria de linhas:** junte toda borda horizontal visível (largura > metade da tela, cor não transparente), ordene por altura e acuse pares a menos de 200px sem texto nem imagem entre eles. Foi assim que as linhas dobradas da marca e da landing apareceram.
- **Troca de passo no checkout:** filme a troca (escolher Pix, abrir dados do boleto, Voltar) e confira que o cartão não muda de lugar, só de altura.
