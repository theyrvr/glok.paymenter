# Pesquisa: sites e documentação de referência

Outubro de 2026. Olhamos Stripe, Vercel, Linear e Resend (sites e docs), com screenshots de página inteira. A ideia não é copiar nenhum deles, e sim entender **por que** eles funcionam e aplicar isso do nosso jeito. As regras que saíram daqui estão em [`DESIGN.md`](./DESIGN.md).

## Sites

### O que se repete

| Padrão | Onde aparece | O que tiramos |
|---|---|---|
| O produto é o herói. A primeira dobra mostra a interface de verdade, grande, logo abaixo do título | Linear (issue aberta com o agente "pensando"), Stripe (checkout, uso de tokens, lista de contas) | O hero do Glok é um painel que funciona sozinho, não uma ilustração |
| A interface se mexe sozinha | Linear (agente digitando), Stripe (gráficos e checkout animados), Vercel (chat do Notion) | Ninguém precisa clicar para entender. Animação mostra o produto trabalhando |
| Logos de clientes e parceiros em **uma cor só**, sem quadro, em linha | Vercel, Linear (brancos sobre preto) | Logos das contas em monocromático, na cor do texto |
| Título curto e afirmativo + parágrafo de "manifesto" em dois tons (branco, depois cinza) | Linear ("A new species of product tool. *Purpose-built for…*"), Stripe | Usamos um parágrafo assim logo depois do hero |
| Cada recurso = título, uma ou duas frases, e uma cena da interface | Linear, Vercel | Grade 2×2 de recursos, cada um com uma cena animada |
| Prova com números concretos | Stripe (US$ 1,9 tri, 99,999%), Vercel (Zapier 100 mi visitas) | Os números do Glok aparecem dentro da simulação (economia em taxas, cobranças) |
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
6. **Endereços reais nos exemplos.** As docs mostram o endereço do Glok que a pessoa está usando, nunca `SEU-DOMINIO`.
7. **Nada de hospedagem própria.** O Glok é um serviço. A documentação fala de como usar, não de como instalar.
8. **Verbos HTTP coloridos** nas tabelas de rotas (GET, POST, PATCH, DELETE), como na Stripe.
