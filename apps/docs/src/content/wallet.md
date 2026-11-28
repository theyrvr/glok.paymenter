# Carteira

A Carteira é uma conta de recebimento separada das contas que a empresa conecta à Sarah. Cadastro, saldo, chaves Pix, saques, assinatura e avisos ficam nessa trilha própria; ela não transforma uma conexão de gateway em conta da Carteira.

## Estado de disponibilidade

A Carteira pode aparecer no painel como **em preparação**. Nesse estado, ela não abre conta no modo real, não liga recebimentos e não inicia uma cobrança. A disponibilidade depende da operação contratada, da revisão dos avisos aplicáveis e da análise cadastral da instituição parceira.

Esta documentação explica o comportamento do produto quando ele estiver indicado como disponível no painel. Não é confirmação de oferta, parceria aprovada ou operação financeira em produção. Veja também o [estado público da Carteira](https://SEU-DOMINIO/carteira).

## Quando a Carteira estiver disponível

1. A dona da empresa contrata a mensalidade no painel.
2. Ela envia o cadastro para a análise da instituição parceira.
3. Depois da aprovação, escolhe se a Carteira entra nas regras de recebimento.

A mensalidade ou o envio do cadastro não criam uma conta por si só. A abertura só é concluída quando a instituição confirma a análise.

## Recebimentos e saldo

Uma Carteira aprovada pode participar do roteamento junto das contas conectadas, mas continua isolada delas:

- só entra no recebimento quando a dona liga a rota;
- não recebe cobranças com split nem taxa de aplicativo;
- fica fora de novas cobranças enquanto houver uma retenção informada;
- em uma retenção por infração Pix, a rota é desligada e não volta sozinha.

Recebimentos, devoluções, saques, taxas e ajustes ficam em um histórico imutável da própria Carteira.

## Saques

O saldo sai apenas para chaves Pix salvas nessa Carteira. No modo real, uma chave nova espera uma hora antes de poder receber um saque. A dona também define o limite de 24 horas e se uma chave de API completa pode criar saques.

Se a instituição não confirmar a criação de um Pix, o saque fica marcado como **em conferência**. Não envie o mesmo saque de novo: a Carteira não o repete automaticamente.

## Antecipação de recebíveis

No painel, a dona pode simular as condições de antecipação de um recebível elegível de cartão ou boleto. A consulta só está disponível no modo real, não movimenta dinheiro nem solicita uma antecipação. Se a instituição pedir documentos, a Sarah apenas mostra esse aviso: ela não envia arquivos nem faz o pedido por esta tela.

## Retenções e MED

Uma retenção é registrada separadamente do histórico de movimentações. Quando a instituição informa uma possível infração Pix, a Carteira abre uma MED em análise e prepara um rascunho interno; ele não é enviado automaticamente.

Confira as provas, a entrega e o canal exigido antes de qualquer resposta. A presença de um rascunho não significa que a defesa foi protocolada.

## Segurança e separação

A chave técnica da Carteira é recebida uma única vez e fica cifrada no servidor. Ela nunca aparece no painel, na API pública, em respostas administrativas ou nos logs. Os dados cadastrais também ficam em um registro cifrado e separado das credenciais das contas conectadas.

Para consultar o estado e os saques pela API, veja [API da Carteira](/api-wallet).
