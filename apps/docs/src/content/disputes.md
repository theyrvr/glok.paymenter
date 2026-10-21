# Contestações (MED e chargeback)

Às vezes o cliente pede o dinheiro de volta pelo banco, sem falar com você:

- **MED** (Mecanismo Especial de Devolução): no Pix, quando o cliente diz que caiu num golpe ou não recebeu o que comprou.
- **Chargeback**: no cartão, quando o cliente não reconhece a compra.

Nos dois casos existe um **prazo** para você mostrar que a venda é legítima. Se ninguém responde, o dinheiro volta para o cliente.

## Onde aparece

Em **Contestações** no painel, com as abertas no topo e ordenadas pelo prazo. A página inicial também avisa quando tem alguma esperando resposta, e o pagamento ganha um aviso com o botão **Responder**.

Pela API, `GET /v1/disputes?status=open`. E pelos avisos `dispute.created`, `dispute.updated` e `dispute.closed`.

## Como cada conta trata

Nem toda conta avisa contestações pela API. Algumas cuidam de tudo no próprio painel; nesses casos a SuyPay mostra, em **Contestações**, onde responder, e marca o pagamento como devolvido se o dinheiro voltar ao cliente.

| Conta | Aviso na SuyPay | Responder pela SuyPay | O que a defesa aceita |
|---|---|---|---|
| Stripe | chargeback | sim | texto e links, e cada prova no campo próprio (cliente, IP, rastreio, acessos) |
| Woovi | MED | sim | texto (até 500) e pelo menos um link |
| ClownPay | MED | sim | texto (10 a 3.000) e de 1 a 10 links |
| Wyvi Pay | MED | sim | só texto, de 20 a 1.000 caracteres, **sem links** |
| Efí | MED (a SuyPay consulta todo dia e ao abrir Contestações) | sim | texto de 20 a 1.000 caracteres |
| Mercado Pago | chargeback | não, responda no painel do Mercado Pago | |
| Asaas | chargeback | não, responda no painel do Asaas | |
| Appmax | chargeback | não, responda no painel da Appmax | |
| InvictusPay | MED e chargeback | não, responda no painel da InvictusPay | |
| Pagar.me | chargeback perdido | não, a defesa é no painel do Pagar.me | |
| Inter, EvoPay, TriboPay, RivooPay, Pagmaster, PagBank, KavroPay | não avisam pela API | responda no painel da conta | |

Para os avisos chegarem, o endereço de avisos da conta precisa estar cadastrado nela com os eventos de contestação. Veja [Conectar contas](/connections). Na Efí, a aplicação precisa dos escopos `gn.infractions.read` e `gn.infractions.write`; na Wyvi Pay, a chave precisa de `disputa:responder`.

> A defesa é uma só por contestação na maioria das contas: depois de enviada, não dá para corrigir. A SuyPay confere o tamanho do texto e os links de acordo com a conta antes de mandar.

## Defesa automática

Toda contestação ganha uma defesa assim que chega, MED ou chargeback, sem você fazer nada. A SuyPay junta as provas da venda, escreve o texto (com IA; se a IA estiver fora do ar, por um modelo com os mesmos fatos) e:

- Nas contas que recebem a defesa pela API (Woovi, ClownPay, Wyvi Pay, Efí, Stripe), **envia na hora**, no tamanho e com os links que cada conta aceita. Na lista aparece **Defesa enviada**.
- Nas outras, a defesa fica pronta em **Contestações**: abra, copie e cole no painel da conta.
- Se o envio falhar, o texto vem preenchido em **Responder** para você conferir e mandar. A SuyPay também tenta de novo todo dia.

A defesa usa só fatos registrados e nunca inventa pedido, nota ou rastreio.

### O que decide um MED

O MED não é um chargeback. Pelo [Guia do MED do Banco Central](https://www.bcb.gov.br/estabilidadefinanceira/pix), ele só cabe com **fundada suspeita de fraude cometida pelo recebedor** ou com falha operacional de um banco. Não basta o pagador dizer que não reconhece a compra: o banco dele precisa indicar que o vendedor foi quem aplicou o golpe. A defesa responde ao motivo com a regra certa:

| Motivo informado | O que a defesa mostra |
|---|---|
| Golpe, fraude, não reconhece | não houve fraude do vendedor; quem pagou foi identificado e pagou na sua página; dinheiro usado para comprar de um terceiro de boa-fé não volta |
| Não recebeu | a entrega (rastreio, data, acessos, nota). Sem a entrega, este é o caso mais difícil |
| Atraso, não gostou, diferente do esperado | desacordo comercial não é hipótese de MED; se resolve na Justiça |
| Pix errado, repetido, arrependimento | erro do pagador não é hipótese de MED |
| Falha operacional | o Pix foi iniciado pelo pagador e caiu no valor certo |

### Provas que a SuyPay junta

| Prova | De onde vem |
|---|---|
| Pagamento confirmado | valor, data e hora, identificador do Pix (E2E) |
| Comprador identificado | nome, CPF/CNPJ, e-mail e celular da cobrança |
| Pagou na sua página | aparelho, navegador e IP de quem gerou o Pix ou digitou o cartão na página de pagamento, com a hora |
| Comprovante aberto | quando o comprador abriu o comprovante depois de pagar |
| **Entrega comprovada** | o que você registrar: rastreio, entrega, acessos, nota fiscal. **A prova que mais pesa** |
| Cliente recorrente | compras anteriores pagas e nenhuma outra contestação |

Em **Contestações**, cada uma mostra essa lista, com o que já está provado e o que falta. Pela API: `GET /v1/disputes/:id/proofs`.

### Registre a entrega

Assim que enviar o produto ou liberar o acesso, registre. Se o cliente contestar depois, a prova já está lá. No painel, abra o pagamento e use **Comprovar entrega**. Pela API:

```bash
curl https://SEU-DOMINIO/api/v1/payments/pay_.../fulfillment \
  -H "Authorization: Bearer suy_test_..." \
  -H "Content-Type: application/json" \
  -d '{
    "type": "digital",
    "access_granted_at": "2026-10-21T14:30:00-03:00",
    "access_log": [{ "at": "2026-10-21T15:02:00-03:00", "what": "Assistiu à aula 1", "ip": "189.40.12.34" }],
    "invoice_number": "1042"
  }'
```

`type` é `physical` (produto enviado: `carrier`, `tracking_code`, `tracking_url`, `delivered_at`, `delivered_to`), `digital` (acesso ou arquivo: `access_granted_at`, `access_log`) ou `service`. Também valem `invoice_number`, `invoice_url`, `customer_contact` e até 10 `urls`. Cada envio troca os campos mandados e mantém os outros; `access_log` vai somando (até 30). Se houver uma contestação aberta sem defesa enviada, ela é escrita de novo com a prova nova. Pelo MCP, a ferramenta é `record_fulfillment`.

### Dossiê da venda

O primeiro link de prova de toda defesa é o **dossiê**: uma página com tudo o que a SuyPay sabe da venda, a regra do Banco Central e a lista de provas, com CPF e IP mascarados. Quem analisa no banco lê os fatos, não só o seu texto. O endereço não dá para adivinhar e está em `GET /v1/disputes/:id/proofs` (`dossier_url`).

### Perdeu? Ainda dá para contestar

Desde 01/09/2026 (Instrução Normativa BCB 766/2026), quem recebeu de forma legítima e teve o dinheiro devolvido por um MED pode contestar a devolução em **até 80 dias**. Quando um MED é perdido, a SuyPay já escreve essa contestação: abra o MED em **Contestações**, copie e envie ao atendimento da conta antes do prazo que aparece ali.

O objeto `dispute` traz tudo em `auto_defense`: `text`, `urls`, `sent`, `error`, `ground` (o motivo entendido), `by` (`ai` ou `template`) e, num MED perdido, `contest` (`text`, `urls`, `until`).

## Responder

Conte o que foi vendido, quando foi entregue e para quem, com número do pedido, nota ou rastreio. Nas contas que aceitam links, junte links públicos das provas: nota fiscal, comprovante de entrega, conversa. Na Wyvi Pay, descreva as provas só no texto: ela recusa qualquer link.

```bash
curl https://SEU-DOMINIO/api/v1/disputes/dp_.../evidence \
  -H "Authorization: Bearer suy_test_..." \
  -H "Content-Type: application/json" \
  -d '{
    "text": "Plano anual comprado em 12/10. O cliente acessou 8 vezes e recebeu a nota fiscal por e-mail.",
    "urls": ["https://sualoja.com/nf/1042.pdf"]
  }'
```

## Situações

| `status` | Quer dizer |
|---|---|
| `open` | esperando a sua resposta |
| `under_review` | resposta enviada, o banco está analisando |
| `won` | você ganhou, o dinheiro fica com você |
| `lost` | o dinheiro voltou para o cliente. O pagamento passa para `refunded` |
| `canceled` | o cliente desistiu da contestação |

## Testar

No modo de teste, abra um pagamento já pago da conta de teste e clique em **Simular contestação**.
