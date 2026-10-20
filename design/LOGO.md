# Regras de logo da SuyPay

A logo é desenhada, não digitada. Qualquer pessoa do time consegue redesenhar com papel quadriculado, régua e compasso, e o arquivo sai de um script (`node design/logo/build.mjs`), não de um programa de desenho. Por que essas regras existem está em [`RESEARCH.md`](./RESEARCH.md#logos-dos-provedores).

## A nossa logo

| Peça | Arquivo | Onde usar |
|---|---|---|
| **Assinatura** (símbolo + nome) | `logo/suypay-lockup.svg`, `-light.svg` | topo do site, do painel e das docs, login, página de pagamento |
| **Nome** sozinho | `logo/suypay-wordmark.svg`, `-light.svg` | rodapé, "Página de pagamento da suypay", textos corridos |
| **Símbolo** | `logo/suypay-symbol.svg`, `-mono.svg` | favicon, ícone do app, avatar em rede social, espaços menores que 24px |

No código: `Logo` (assinatura), `Logo symbol={false}` (nome) e `LogoSymbol` em `ui/brand.tsx`.

A página pública **/marca** (`pages/Brand.tsx`) mostra estas regras, as cores, a tipografia, o movimento, a escrita e os usos errados desenhados de verdade. Os SVGs para baixar ficam em `apps/web/public/brand/` e saem do mesmo `build.mjs` que escreve `design/logo/`.

### Grade

Tudo cabe numa grade de 10 unidades:

- **Altura-x 40, traço 10, descendente 20.** Não há letra alta: "suypay" só tem x-altura e descendente, por isso a palavra fica compacta e lê bem pequena.
- **Só retas e círculos.** Cada letra é uma linha central com traço de espessura 10: retas e arcos de raio 15 (7,5 no "s"). Pontas retas (`butt`), nunca arredondadas: o topo das letras forma uma linha reta.
- **Um módulo, a curva.** u, y e a são a mesma curva em U de raio 15. O p é o a espelhado com a haste descendo. O y é o u com a haste descendo e virando à esquerda.
- **O "s" são duas meias-voltas** empilhadas (raio 7,5): a venda que vai por uma conta e volta pela outra. É também o símbolo.
- **Espaço entre letras: 8** (quase um traço). Largura: s = 32, demais = 40. Palavra inteira: 272 × 60.

### Símbolo

- O "s" em tinta escura `#1a0510` sobre um quadrado **Rosa SuyPay** `#ff3d7f` com cantos de **24 %** do lado.
- O "s" ocupa 62 % da altura-x da grade, centrado. Dá para ler em 16px (favicon).
- Versão `mono`: quando só existe uma cor (carimbo, bordado, nota fiscal), quadrado na cor do texto e "s" na cor do fundo.

### Assinatura

- O quadrado tem **1,25 altura-x** (50 na grade) e fica **centrado na faixa da altura-x**, não na palavra inteira. Se centrar na palavra, o descendente puxa o símbolo para baixo.
- Distância entre símbolo e nome: **2 traços** (20).
- Área de proteção: um quadrado do símbolo em volta de tudo.
- Tamanho mínimo: 16px de altura no nome; abaixo disso, só o símbolo.

### Cor

- O nome usa a cor do texto (`currentColor`): branco quente no escuro, tinta no claro.
- O símbolo é sempre rosa com "s" escuro, nos dois temas. É a única peça da marca que não troca de cor.
- Nunca: gradiente, contorno, sombra, brilho, "pay" em outra cor, rosa no nome inteiro.

### Não fazer

- Digitar "suypay" numa fonte qualquer no lugar da logo. A logo não depende de fonte carregada.
- Esticar, inclinar, girar ou mudar o espaçamento.
- Colocar o símbolo dentro de outra forma (círculo, outro quadrado).
- Escrever "SuyPay" ao lado da logo (a logo já é o nome).

## Regras para criar qualquer logo nossa

Valem para a logo da SuyPay, para produtos novos (um ícone de recurso, uma sub-marca) e para redesenhar a atual. Saíram de olhar as logos das contas que conectamos e das nossas referências (ver `RESEARCH.md`).

1. **Comece pelo nome em minúsculas.** Woovi, Efí, Pagar.me, Appmax, Stripe, Rivoo e TriboPay escrevem o nome em caixa-baixa; é o que soa como produto, não como banco. Maiúsculas só se o nome pedir.
2. **Uma grade, um traço.** Defina altura-x, espessura e raio antes de desenhar e não abra exceção por letra. Se uma letra precisa de outra regra, simplifique a letra, não a regra.
3. **Só primitivas.** Retas, círculos e arcos de 90° ou 180°. Se não dá para descrever a letra em uma linha de `path` (M, H, V, A), está complicada demais.
4. **Ache o módulo.** Procure a forma que se repete nas letras (para nós, a curva em U) e construa o resto a partir dela. É isso que faz a logo parecer uma família e não letras soltas.
5. **O símbolo sai da palavra.** Nada de ícone inventado do lado (cofre, raio, escudo): use uma letra da própria logo, como a TriboPay ("tp") e a Appmax. Teste em 16px antes de aprovar.
6. **Uma cor carrega a marca.** O nome vai na cor do texto; a cor da marca fica no símbolo. Pintar "pay" de outra cor é o clichê do setor (TriboPay, dezenas de gateways) e não vamos repetir.
7. **Distância das contas.** A logo não pode lembrar a de uma conta que conectamos: compare lado a lado com a grade de logos do site antes de aprovar. Cor de marca também: azul (Asaas, Mercado Pago), verde (Pagar.me, Woovi, TriboPay), laranja (Efí, Inter) e violeta (Stripe, Appmax) já têm dono.
8. **O arquivo é código.** A logo sai de `design/logo/build.mjs`, com a grade escrita em números. Quem mudar a logo muda o script, roda e confere os SVGs gerados; nunca edita o SVG à mão.
9. **Teste nos dois temas, em 16, 24, 32 e 96px,** e ao lado dos logos das contas (que são monocromáticos). Use o mesmo Chromium dos screenshots (regra do processo único em `MOTION.md`).
