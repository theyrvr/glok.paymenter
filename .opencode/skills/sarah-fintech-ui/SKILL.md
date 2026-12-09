---
name: sarah-fintech-ui
description: Padrões de interface financeira da Sarah para dashboard, admin e checkout. Use ao desenhar indicadores, tabelas, filtros, status, valores, saldos, taxas, assinaturas e ações sensíveis. Prioriza clareza, confiança e leitura rápida.
---

# Sarah — UI financeira

## Princípios

- **Confiança vem da precisão.** Todo valor tem origem, data e estado. Não inventar métricas, projeções, taxas ou depoimentos.
- **A decisão primeiro.** O dado que muda a próxima ação fica no topo; histórico e detalhe vêm depois.
- **Sem ruído.** Nada de card decorativo, gradiente, gráfico sem dado ou KPI repetido.
- **Dinheiro não é decoração.** Valores não rolam sem parar; o número deve ser legível no primeiro quadro.

## Formatação

- API em centavos; tela em reais via `money()` (`apps/web/src/lib/format.ts`).
- `R$ 1.234,56`, `tabular-nums`, sem reticências em valores de destaque (`cqi` + tamanho fluido).
- Datas via `date()`; status via `Status`/`Badge` com texto, nunca só cor.
- Estados de pagamento: use `STATUS_LABEL`/`STATUS_TONE`; não criar sinônimos por tela.
- Taxa, líquido e bruto precisam de rótulos inequívocos. “Cai na sua conta” é melhor que “valor líquido” no painel.
- Percentuais com uma casa quando necessário; nunca arredondar para esconder diferença relevante.

## Tabelas e listas

- Desktop: tabela com hierarquia tipográfica (principal forte, secundário pequeno) e alinhamento numérico à direita.
- Celular: cards tocáveis via `DataList`, sem rolagem horizontal.
- Filtros: busca com debounce, `Segmented` até 3 opções, `Select` acima disso.
- Paginação: “Mostrar mais” com `usePagedApi`; não atualizar ao vivo depois de paginar.
- Linha nova ou alterada acende por um instante (`useFreshRows`), status troca no lugar (`Swap`).
- Ação em linha só aparece se o cargo permite; a API continua recusando.

## Indicadores

- Cada número tem rótulo, período e uma frase de contexto verdadeira.
- Não usar gráfico quando uma lista responde melhor; não usar pizza para comparar contas.
- Cores de série fixas por conta (`--series-*`), nunca rosa.
- Estados vazios explicam o que fazer; nunca mostrar “R$ 0,00” como se fosse dado quando a consulta falhou.

## Assinaturas e planos

- Separar **preço do software** de **tarifas de processamento**.
- A fonte de verdade dos planos é `shared/plans.ts` (ou o módulo central indicado em `docs/ARCHITECTURE.md`).
- Benefícios e limites devem vir dessa fonte; não duplicar preços em landing, dashboard, admin e docs.
- Upgrade, downgrade, renovação e cancelamento precisam dizer quando o efeito acontece.

## Checkout e ações sensíveis

- Dados de cartão só no iframe do cofre; nunca no DOM da Sarah.
- Ações de bloquear, suspender, cancelar, devolver, revogar ou remover usam `danger` + confirmação clara.
- Confirmação diz o efeito, o que permanece e como reverter quando possível.
- Erro financeiro diz o que fazer e preserva o código para suporte.

## Revisão

Procure: valores sem contexto, status só por cor, tabela apertada, ação destrutiva disfarçada, dado fictício, promessa sem lastro, duplicação de preço, mistura entre saldo da Sarah e saldo da conta conectada.
