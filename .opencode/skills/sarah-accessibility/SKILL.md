---
name: sarah-accessibility
description: Acessibilidade e responsividade da Sarah. Use ao construir ou revisar telas, formulários, tabelas, menus, modais, checkout e docs. Busca WCAG 2.2 AA, com a exceção consciente de movimento definida pelo proprietário.
---

# Sarah — acessibilidade e responsividade

## Base

- HTML semântico: `header`, `nav`, `main`, `section`, `h1`–`h6`, `button`, `a`, `label`, `table`.
- Todo controle tem nome acessível. Botão só com ícone usa `IconButton` (`label`) ou `aria-label`.
- Foco visível: `--ring` nos controles; campos mostram foco no contorno do wrapper, não no `<input>` interno.
- Teclado: tabulação lógica, Escape fecha camadas, foco preso em diálogo e devolvido ao gatilho.
- Contraste: texto normal 4,5:1; texto grande 3:1; componentes e foco 3:1. Nunca usar rosa como texto pequeno sobre fundo escuro sem conferir.
- Status nunca só por cor: `Badge`/`Status` têm texto e, quando útil, ponto/ícone.
- Formulários: label visível, `hint`, mensagem de erro associada, `aria-invalid` quando disponível; não usar placeholder como label.
- Imagens informativas com `alt`; decorativas com `alt=""`.
- Tabelas: `<th>` com escopo; no celular, `DataList` com labels visíveis.
- Área de toque mínima 44×44px; espaçamento de 8px entre alvos.
- Não desabilitar zoom; viewport já tem `viewport-fit=cover`.

## Responsividade

- Mobile-first: 390px, 640px, 940px, 1264px, ultrawide.
- Nada de rolagem horizontal da página; tabelas e código rolam dentro do próprio bloco.
- Tipografia e espaçamento com `clamp()`; laterais com `--gutter`.
- Diálogos viram bottom sheet no celular, com arraste e rolagem interna.
- Menus longos não escondem itens atrás da barra inferior; o shell já ajusta a rolagem.
- O admin não é uma versão reduzida: no celular vira triagem, uma decisão por vez.

## Exceção consciente

O proprietário decidiu que **as animações sempre rodam** e que não haverá botão de pausa nem desligamento por `prefers-reduced-motion`. Isso não segue o WCAG 2.2.2. Não “corrija” essa decisão sem pedido explícito. Ainda assim: nada pisca mais de 3 vezes por segundo e cenas param fora da tela/aba escondida.

## Checklist

1. Navega só com teclado?
2. Foco aparece e não fica preso?
3. Contraste nos dois temas?
4. 390px sem overflow?
5. Labels, erros e instruções associados?
6. Botões só com ícone têm nome?
7. Tabela/lista tem cabeçalhos e labels?
8. Nenhum texto abaixo de 11px em 390px?
