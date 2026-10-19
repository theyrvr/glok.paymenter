# Empresas e equipe

## Entrar

O acesso é sempre pela conta do GitHub. No primeiro acesso, a SuyPay cria uma empresa para você.

## O endereço da empresa

Cada empresa tem um endereço próprio no painel: `dash.suypay.com/loja-da-maria`. Ele aparece no navegador e nos links que você manda para a equipe, então um link sempre abre a empresa certa, mesmo com duas abas abertas em empresas diferentes.

Duas empresas podem ter o mesmo nome; o endereço nunca se repete (`loja-da-maria`, `loja-da-maria-2`). Quando você participa de duas com o mesmo nome, o seletor mostra o endereço embaixo de cada uma. Para trocar o endereço, vá em **Configuração → Geral**. Links antigos param de abrir a empresa.

## Convidar pessoas

Em **Configuração → Equipe → Convidar**, escolha:

- **Como a pessoa entra:** o cargo dela (veja abaixo);
- **Por quanto tempo o link vale:** 1, 7 ou 30 dias;
- **Quantas pessoas podem usar:** uma só ou sem limite.

Mande o link por onde quiser. Quem abrir entra com o GitHub e já cai na sua empresa. Dá para cancelar um link a qualquer momento.

## Cargos

| | Dona | Admin | Financeiro | Desenvolvedor | Vendedor | Leitura |
|---|---|---|---|---|---|---|
| Ver vendas e clientes | sim | sim | sim | sim | sim | sim |
| Criar cobranças | sim | sim | sim | sim | sim | não |
| Devolver dinheiro | sim | sim | sim | não | não | não |
| Responder contestações | sim | sim | sim | não | não | não |
| Ver saques e subcontas | sim | sim | sim | não | não | sim |
| Fazer saques | sim | sim | sim | não | não | não |
| Escolher as chaves Pix que recebem saques | sim | não | não | não | não | não |
| Conectar contas e mudar regras | sim | sim | não | não | não | não |
| Chaves de API, webhooks e apps OAuth | sim | sim | não | sim | não | não |
| Autorizar apps de terceiros | sim | sim | não | não | não | não |
| Convidar pessoas e mudar cargos | sim | sim | não | não | não | não |

O cargo vale para tudo: o painel esconde o que a pessoa não pode, e a API recusa do mesmo jeito.

- **Admin** só é dado ou tirado pela dona. Um admin não promove outra pessoa a admin nem remove um admin.
- **Dona** é uma por empresa. Para passar a empresa para outra pessoa, use **Transferir empresa** em Equipe: ela vira dona e você vira admin.
- Qualquer pessoa, menos a dona, pode **sair da empresa** em Configuração → Geral.

## Várias empresas

Atende mais de um cliente? Crie uma empresa para cada um, pelo seletor no topo do menu. Cada empresa tem as próprias contas, vendas, chaves e equipe, sem nenhuma mistura. Trocar de empresa mantém a tela em que você está.
