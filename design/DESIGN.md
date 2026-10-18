# Regras de design do Glok

Tokens em [`tokens.css`](./tokens.css), usados pelo painel e pela documentação. Nenhuma cor, raio ou sombra fora dele. O porquê de várias regras está em [`RESEARCH.md`](./RESEARCH.md).

## Marca

- **O nome é a logo.** "glok" em Geist Bold, minúsculo, com −0,05em, convertido em contorno (`Logo` em `ui/brand.tsx`). Nada de símbolo ao lado.
- A logo usa a cor do texto (`currentColor`). Nunca em gradiente.
- O favicon é o "g" da mesma logo, branco sobre `--brand`.

## Base

- **Escuro por padrão.** Fundo `#07080b` com superfícies em camadas (`--surface`, `-2`, `-3`). O tema claro é opcional.
- **Fundo liso.** Sem grade, bolhas desfocadas, gradiente ou brilho atrás do conteúdo. Cor e movimento ficam no produto.
- **Mobile-first.** O CSS começa no celular e cresce em `640`, `940` e `1264px`, os mesmos breakpoints do Stripe.
- **Fluido.** Tipografia e espaçamentos com `clamp()`, e laterais com `--gutter` (16–40px). Nada de rolagem horizontal.

## Cor

- **Violeta** (`--brand`): ações principais, foco e item ativo. No máximo um botão principal por área.
- **Lima** (`--lime`): destaques positivos, como economia e itens marcados. Usar pouco.
- **Status** (ok, aviso, erro, info): sempre com texto ou ícone junto, nunca só a cor.
- **Logos das contas:** os arquivos oficiais de cada marca, desenhados em uma cor só (a do texto) com `ProviderLogo`. Sem quadro branco. O Mercado Pago usa a versão de traço do próprio logo (`mercadopago-mono.svg`).
- **Gradiente:** nenhum em texto, fundo ou card.
- **Gráficos:** `--series-1..5`, cada cor sempre presa à mesma conta.

## Tipo

- **Fontes:** Geist para a interface e Geist Mono para códigos e IDs.
- **Títulos:** peso 600–650, `letter-spacing` de −0,025 a −0,055em e altura de linha curta. Quanto maior o título, mais fechado o espaçamento.
- **Valores em dinheiro:** sempre com `tabular-nums` e no formato `R$ 1.234,56`. A API usa centavos; a tela, sempre reais.

## Forma e movimento

- **Raios:** 10px em campos e botões, 18px em cards, 24px em modais e sheets, e pílula nos botões grandes do site.
- **Movimento:** saída com `cubic-bezier(.25,1,.5,1)` e ênfase com `(.05,.7,.1,1)`, em 140, 220 ou 420ms. Tudo desliga com `prefers-reduced-motion`.
- **Animação mostra o produto trabalhando.** No site, as cenas rodam sozinhas (`useTicker`): param fora da tela, não rodam com "reduzir movimento" e o quadro parado também precisa fazer sentido. Se a pessoa mexe num bloco, a animação dele para.
- **Uma ideia por cena.** Cada animação conta uma coisa só, em no máximo dois tempos (chega → pago). A do topo do site é uma lista curta de vendas e a economia somando; queda de conta, log e conferência ficam nas cenas dos recursos. Nada de KPIs, gráficos e status piscando todos juntos.
- **Ritmo calmo:** um passo a cada 1,2 a 2,4 s. Se precisar explicar a cena em mais de uma frase, ela está complicada demais.
- **Sem enfeite em loop:** nada de marquee, pulso decorativo, glow que segue o mouse ou card que sobe no hover.
- **Foco:** anel duplo (`--ring`), sempre visível. Em campos de texto o foco fica no contorno do campo (`.input:focus-within`), nunca no `<input>` de dentro, senão aparece uma caixa dentro da caixa.

## Componentes

- **Nada nativo:** sem `select`, `checkbox`, `date` ou `confirm()` do navegador. Use `Select`, `Checkbox`, `Switch`, `Segmented`, `Chips`, `DateRangePicker`, `MoneyInput`, `Stepper`, `useConfirm` e `useToast`.
- **Diálogos** viram **bottom sheet** no celular (com arraste para fechar). Menus e selects também. Nada dentro deles pode ser mais largo que a tela: teste todo diálogo em 390px.
- **Listas** são tabela no desktop e cards tocáveis no celular (`DataList`).
- **Painel no celular:** barra inferior com o botão central **Nova cobrança**. No desktop, menu lateral e `⌘K` para buscar.
- **Toda lista vazia** diz o que fazer e oferece a ação.
- **Grades de números** (`.stats`) nunca deixam buraco: se sobrar uma célula na linha, a última ocupa a linha inteira.
- **Ícone do Pix** é o símbolo oficial (losango de quatro peças, preenchido), sempre em `#32bcad` ao lado do texto "Pix".

## Texto

- **Português simples, falando com você.** Frases curtas, sem jargão: "Cai na sua conta", e não "valor líquido". "Se uma conta cair, a venda passa pela outra", e não "failover".
- **O produto é o Glok.** Mercado Pago, Asaas, Efí e Stripe são *contas que você conecta*, não o produto.
- **Botões começam com verbo:** "Conectar conta", "Criar cobrança".
- **Erros dizem o que fazer:** "O Asaas precisa do CPF ou CNPJ do cliente."
- **Sem jargão de integração no site.** A página inicial fala de cobrar, receber e economizar. Código, API, MCP e nomes de assistentes de IA ficam na documentação e na tela de desenvolvedores.
- **Nunca mostrar SDK, biblioteca ou recurso que não existe.** O Glok é uma API HTTP e um servidor MCP. Exemplos usam `curl` ou JSON.

## Site

Ordem da página inicial: título e botões → vendas ao vivo (simulação simples) → logos das contas → parágrafo em dois tons → como funciona (3 passos) → recursos (2×2, cada um com uma cena) → calculadora → como cobrar (painel, link, site; sem código) → perguntas → chamada final.

- Um título por seção, curto. Rótulo pequeno em cinza acima (`kicker`), nunca colorido.
- Nada de selo "Novo" sobre o título nem lista de benefícios com ✓ embaixo dos botões.
- Números da simulação vêm das taxas públicas reais das contas (`landing/sim.ts`).

## Documentação

- **Duas abas:** Guias (como fazer) e Referência da API (rotas e campos). A barra lateral mostra só a aba atual.
- **Referência:** visão geral (endereço, autenticação, centavos, idempotência, paginação) → um recurso por página → erros.
- **Toda página:** breadcrumb, botão "Copiar página" (Markdown), sumário à direita, anterior/próximo dentro da aba.
- **Exemplos usam o endereço real.** No Markdown, escreva `https://SEU-DOMINIO`; a página troca pelo endereço do Glok que a pessoa usa.
- **O Glok é um serviço.** A documentação não fala de hospedar, instalar ou configurar servidor.

## Contas (provedores)

Regras que valem para toda conta, inclusive as que entrarem depois. O código está em `server/providers/`.

- **Cada conta declara o que faz** em `capabilities`: Pix Automático, contestações, resposta de contestação, parcelas máximas e os dados do cliente que ela exige (`requires`). O painel e as regras leem daí; nada de `if (provider === ...)` espalhado.
- **Faltou dado, pula a conta.** Se a conta exige e-mail, celular, CPF/CNPJ ou endereço e a venda não tem, ela é pulada (`skipped` no histórico) e a venda segue para a próxima. O formulário marca como obrigatório o que todas as contas pedem e explica o que só algumas pedem.
- **Erro tem código.** Todo erro de conta vira um `FailureCode` (`card_declined`, `missing_document`, `invalid_credentials`...) com uma frase em português que diz o que fazer (`FAILURE_MESSAGE`). A mensagem original da conta vai junto, entre parênteses.
- **Quando tentar a próxima:** fora do ar, lenta, limite de uso ou chaves quebradas → próxima conta. Problema na venda (cartão recusado, CPF inválido) → para, porque outra conta recusaria igual.
- **Aviso não é confiável sozinho.** Todo webhook é conferido (assinatura quando a conta assina; senão, buscando de novo na API da conta) antes de mudar qualquer coisa.
- **Conta nova** precisa de: logo oficial em uma cor (`public/logos`), linha em `PROVIDERS` (`ui/brand.tsx`), ajuda de webhook em `Connections.tsx`, seção em `connections.md` e linha na tabela "O que cada conta faz".
