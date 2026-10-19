# Regras de movimento: cenas, prévias e tutoriais

Como a SuyPay usa animação no site, no painel e nas docs. Referências estudadas em outubro de 2026: MagnusPay, Stripe, Linear, Vercel e Resend, além dos sites das contas que conectamos (detalhes em [`RESEARCH.md`](./RESEARCH.md#movimento-magnuspay-e-big-techs)). Tokens de tempo e curva em [`tokens.css`](./tokens.css).

## Princípio

**Animação mostra o produto trabalhando.** Se o movimento não ensina o que a SuyPay faz (escolher a conta, desviar de queda, conferir, cobrar sozinho), ele não entra. Enfeite em loop não ensina nada e cansa.

## Os cinco tipos de movimento

### 1. Cena (prévia do produto)

Um desenho de traço do que a SuyPay faz, rodando sozinho: a venda indo pela conta mais barata, desviando de uma conta fora do ar, o mês pago sozinho, a conferência. O movimento é o **caminho rosa se desenhando** (`fg-hot`) com um brilho curto correndo por ele uma vez (`fg-spark`), e a caixa que muda de estado.

- **Uma ideia por cena, no máximo dois tempos** (chega → pago). Se precisar de mais de uma frase para explicar, divida em duas cenas ou corte.
- **Desenho, não miniatura de tela:** linhas e caixas na grade da logo, logos reais das contas, poucas palavras. Nada de painel encolhido, mão segurando celular ou mockup 3D.
- **Números verdadeiros:** taxas públicas das contas (`landing/sim.ts`), nomes e valores plausíveis.
- **O quadro parado conta a história inteira.** É o que aparece com "reduzir movimento" e antes da cena entrar na tela.
- **Ritmo:** um passo a cada 0,8 a 2,6 s (`useTicker(ms)`), mais lento quanto mais texto o passo troca.
- **Rótulo "simulação"** quando a cena imita dados ao vivo.

- **Formato:** moldura `.fg` (`Fig` em `landing/Figures.tsx`) com o botão de pausa no canto. No topo, `HeroFigure`; nos capítulos, um desenho ao lado do texto; no tutorial, um desenho por passo. Todo desenho tem versão larga e vertical (celular).
- Referências da segunda rodada (Linear, Stripe, Ramp) em [`RESEARCH.md`](./RESEARCH.md#segunda-rodada-19102026-fintechs-ferramentas-e-estúdios).

### 2. Tutorial que roda sozinho

Um passo a passo com a lista de passos de um lado e a tela do passo do outro (`landing/Tutorial.tsx`, seção "Como funciona"). É a versão em movimento dos "3 passos".

- **Até 4 passos**, cada um com título de verbo ("Conecte suas contas") e uma frase.
- **Cada passo é uma cena de dois tempos** e fica parado um tempo a mais para ser lido: preparação → tempo 1 → tempo 2 (`BEAT = 1800ms`, 3 batidas por passo).
- **Barra de progresso fina** no passo ativo, que enche durante o passo. Pausar a cena pausa a barra.
- **Clicar num passo mostra ele completo e para o autoplay:** a pessoa assumiu o controle. O botão de continuar devolve o autoplay.
- **Celular:** a lista vem em cima e a tela embaixo; o passo ativo abre a frase, os outros mostram só o título.
- Com "reduzir movimento", cada passo abre já completo e nada anda sozinho.

### 3. Microinteração

Resposta a algo que a pessoa fez: botão afunda, check aparece, ícone ativo dá um pulinho, linha nova acende (`useFreshRows`). Curta (140 a 420 ms), uma vez, nunca em loop.

### 4. Entrada de seção

Bloco que aparece ao entrar na tela (`enter`: sobe 10px e aparece). Uma vez só, até 900 ms.

- **O conteúdo existe sem a animação.** A MagnusPay sem JavaScript é uma tela preta: tudo começa com `opacity: 0` e só aparece quando o script anima. A primeira tela do Linear também. Aqui, a animação só pode partir de um estado visível ou usar `animation-fill-mode: both` em CSS puro, que roda mesmo sem JavaScript.
- **Nunca título letra por letra.** A MagnusPay quebra "Uma taxa. Zero surpresas." em spans de uma letra: leitor de tela e busca leem "U m a t a x a". Se um dia animar palavras, o título inteiro fica num `aria-label` e os pedaços com `aria-hidden`.

- **Título entra em foco** (`focus-in`: desfoque de 10px → nítido, 900 ms), só no topo. CSS puro com `animation-fill-mode: both`, roda sem JavaScript e na página pré-renderizada.
- **Ao rolar:** `.reveal` usa animação ligada à rolagem (`animation-timeline: view()`), em CSS puro. Navegador sem suporte mostra tudo parado; nunca esconder com JavaScript.

### 5. Número que conta

Contadores (`CountUp`) sobem uma vez quando entram na tela e param no valor final, que é o que fica no DOM e o que o leitor de tela lê. Só com números reais (seção "Números da SuyPay" some enquanto não houver venda real).

## Acessibilidade (obrigatório)

- **Botão de pausa em tudo que se mexe por mais de 5 s** (WCAG 2.2.2). Use `ScenePause`: ícone discreto no canto superior direito da cena, com `aria-label` "Pausar animação" / "Continuar animação".
- **`prefers-reduced-motion`:** nada roda sozinho, o quadro parado aparece e o botão de pausa some (não há o que pausar). O CSS global já zera durações.
- **Fora da tela ou aba escondida, para.** `useTicker` escuta `IntersectionObserver` e `visibilitychange`.
- **Mexeu, parou.** Se a pessoa clica ou escolhe algo dentro de uma cena, a animação daquela cena para.
- **Nada pisca mais de 3 vezes por segundo.** Nada de pulso infinito para chamar atenção.
- **Cenas não roubam foco** nem anunciam cada troca (`aria-live="off"`).

## O que não fazemos

| Não | Onde vimos | Por quê |
|---|---|---|
| Faixa rolando sem fim (marquee) | MagnusPay (criptomoedas), Appmax (faixa "Migre e venda mais") | Não ensina nada, não dá para ler, não para |
| Moedas girando, ícones flutuando, ping infinito | MagnusPay (`coin-spin`, `crypto-float`, `ping`) | Enfeite em loop |
| Fundo de pontinhos, brilho, blobs | MagnusPay (`--hero-dot`), Stripe (gradiente) | Cor e movimento ficam no produto, não atrás dele |
| Página escondida até o script animar | MagnusPay, Linear | Tela preta sem JS, conexão lenta ou robô de busca |
| Título letra por letra | MagnusPay | Acessibilidade e SEO |
| Cena que não é o painel (barras e números soltos em caixinha) | primeira versão da nossa landing | Não mostra o produto; parece enfeite |
| Painel encolhido numa janela (menu, KPIs, lista) | segunda versão da nossa landing | Ilegível pequeno, parece print falso; o dono achou horrível |
| WebGL/3D decorativo, cartão girando | Lusion, Active Theory, Revolut, Nubank | Pesa, derruba celular fraco e não ensina o que a SuyPay faz |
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
| passo de cena | 800 a 2600 ms | `useTicker(ms)` |
| batida de tutorial | 1800 ms | `Tutorial.tsx` |
| título em foco | 900 ms | `focus-in`, hero |

Sem `bounce` com ultrapassagem grande (a MagnusPay usa `cubic-bezier(.34,1.56,.64,1)`): no máximo o pulinho de `--ease-emph`.

## Docs

Tutoriais das docs são texto, passos numerados e exemplos `curl`. Nada se mexe sozinho nas docs: quem está lendo para integrar precisa de calma, não de cena. Imagens do painel, quando houver, são capturas paradas nos dois temas.

## Como construir uma cena nova

1. Escreva em uma frase o que ela mostra. Se não couber, simplifique.
2. Desenhe o quadro parado primeiro (tick 0 / tempo final) e confira que ele sozinho explica.
3. Use `const [ref, tick, ctl] = useTicker(ms)` e coloque `<ScenePause ctl={ctl} />` dentro do bloco.
4. Os estados vêm do `tick`, nunca de `setTimeout` solto: assim pausar, sair da tela e "reduzir movimento" funcionam sem código extra.
5. Teste: em 390 e 1280px, nos dois temas, com e sem "reduzir movimento", pausada e rodando.

## Testar movimento sem matar o celular (signal 9)

O Android mata a sessão inteira (signal 9) quando há processos demais. **Vale para tudo:** screenshot, estudo de site de referência, teste de cena.

- **Um processo por vez.** Nada de `vite dev` + Chromium juntos. Gere o build (`node ../../node_modules/vite/bin/vite.js build` dentro de `apps/web` ou `apps/docs`) e sirva `dist` com um servidor estático **dentro do mesmo script Node** que abre o navegador.
- **Chromium de processo único:** `playwright-core` com `--single-process --no-zygote --renderer-process-limit=1`. **Um navegador e uma página só**: troque tamanho com `setViewportSize` e endereço com `goto`. Fechar a página derruba o navegador nesse modo.
- **API simulada** com `page.route('**/api/**')`. Nunca o banco do `.env` para screenshot.
- **Movimento se testa em quadros:** duas capturas com 1,5 a 3 s de intervalo mostram se a cena anda; `page.emulateMedia({ reducedMotion: 'reduce' })` mostra o quadro parado.
- **Sites de referência:** um site por vez, cada um num lançamento novo do navegador, em sequência (`for` no shell, nunca em paralelo). Se o site bloquear navegador automático (a MagnusPay troca a página por um vídeo do YouTube quando detecta um), não burle: leia o HTML que o servidor entrega e os arquivos CSS (`@keyframes`, `animation`, `cubic-bezier`).
- `playwright-core` não fica no repositório: instale na pasta temporária da sessão.
