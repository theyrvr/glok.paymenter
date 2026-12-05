# Carteira

A Carteira permite acompanhar uma conta de pagamento no Asaas pela Sarah. O **Asaas Gestão Financeira Instituição de Pagamentos S.A.** presta os serviços financeiros da Carteira: abertura e manutenção da conta, análise cadastral, recebimentos, saldo e transferências. A Sarah fornece o software que integra esses serviços ao painel.

O BaaS do Asaas é usado na Carteira. As contas que a empresa conecta por conta própria, inclusive uma conta comum do Asaas, continuam separadas e seguem os contratos de cada uma.

## Estado de disponibilidade

A Carteira pode aparecer no painel como **em preparação**. Nesse estado, não é possível abrir conta no modo real, encaminhar novas cobranças para a conta da Carteira ou iniciar uma assinatura da Carteira na Sarah.

Veja [como consultar a disponibilidade e as condições da Carteira](https://SEU-DOMINIO/carteira).

## Quando a Carteira estiver disponível

1. A dona da empresa assina o recurso da Carteira no painel. A mensalidade é pelo uso do software da Sarah. As tarifas financeiras, quando aplicáveis, seguem as condições do Asaas.
2. Ela envia os dados de abertura e conclui a análise cadastral com o Asaas.
3. Depois que o Asaas aprova a conta, a dona escolhe se a Carteira entra no roteamento das cobranças.

Cancelar a assinatura encerra a cobrança do software. Para tratar da conta de pagamento ou do saldo com a assinatura inativa, fale com o Asaas.

## Recebimentos e saldo

Uma Carteira aprovada pode participar do roteamento junto das contas conectadas, mas continua isolada delas:

- só entra no recebimento quando a dona liga a rota;
- não recebe cobranças com split nem taxa de aplicativo;
- fica fora de novas cobranças enquanto houver uma retenção informada;
- em uma retenção por infração Pix, a rota é desligada e não volta sozinha.

Recebimentos, devoluções, saques, tarifas do Asaas e ajustes ficam em um histórico imutável da Carteira. O checkout da Sarah e o comprovante identificam o Asaas nas cobranças processadas pela Carteira.

## Saques

O saldo sai apenas para chaves Pix salvas nessa Carteira. No modo real, uma chave nova espera uma hora antes de poder receber um saque. A dona também define o limite de 24 horas e se uma chave de API completa pode criar saques.

Se o Asaas não confirmar a criação de um Pix, o saque fica marcado como **em conferência**. Não envie o mesmo saque de novo: a Carteira não o repete automaticamente.

## Antecipação de recebíveis

No painel, a dona pode consultar as condições de antecipação do Asaas para recebíveis elegíveis de cartão ou boleto. A simulação só está disponível no modo real e não movimenta dinheiro. Se o Asaas pedir documentos, a Sarah mostra o aviso; o pedido e o envio de documentos seguem o canal indicado pelo Asaas.

## Retenções e MED

Uma retenção é registrada separadamente do histórico de movimentações. Quando o Asaas informa uma possível infração Pix, a Carteira registra a MED em análise e prepara um rascunho interno; ele não é enviado automaticamente.

Confira as provas, a entrega e o canal exigido antes de qualquer resposta. A presença de um rascunho não significa que a defesa foi protocolada.

## Atendimento do Asaas

Para dúvidas sobre a conta de pagamento ou as operações financeiras da Carteira, fale com o Asaas:

- [0800 009 0037](tel:08000090037) para ligações de pessoa jurídica.
- WhatsApp no **0800 009 0037**, somente mensagens.
- [contato@asaas.com.br](mailto:contato@asaas.com.br).

## Segurança e separação

A chave técnica da Carteira é recebida uma única vez e fica cifrada no servidor. Ela nunca aparece no painel, na API pública, em respostas administrativas ou nos logs. Os dados cadastrais também ficam em um registro cifrado e separado das credenciais das contas conectadas.

Para consultar o estado e os saques pela API, veja [API da Carteira](/api-wallet).
