# Usar com IA (MCP)

A SuyPay tem um servidor MCP: conecte num assistente de IA que aceite MCP e peça as coisas em português.

- "Cria um Pix de R$ 49,90 para a Maria Silva e me manda o link"
- "Quanto eu vendi essa semana, por conta?"
- "Cria um Pix Automático mensal de R$ 99 para a Ana, CPF 529.982.247-25"
- "Tem alguma contestação para responder?"

## Conectar

Crie uma chave em **Desenvolvedores → Chaves e MCP**. Comece por uma chave de teste. Depois, no seu assistente, adicione um servidor MCP com:

- **Endereço:** `https://SEU-DOMINIO/mcp`
- **Cabeçalho:** `Authorization: Bearer suy_test_...` (ou o token de um [app OAuth](/oauth), `suy_oat_...`, que só vê as ferramentas das permissões aprovadas)

A maioria dos apps aceita este formato:

```json
{
  "mcpServers": {
    "suypay": {
      "type": "http",
      "url": "https://SEU-DOMINIO/mcp",
      "headers": { "Authorization": "Bearer suy_test_..." }
    }
  }
}
```

Em apps de linha de comando, costuma ser assim:

```bash
claude mcp add --transport http suypay https://SEU-DOMINIO/mcp \
  --header "Authorization: Bearer suy_test_..."
```

## Ferramentas

| Ferramenta | |
|---|---|
| `create_payment` | criar Pix, boleto ou cartão (devolve o link de pagamento) |
| `create_payment_link` | criar um link em que o cliente escolhe como pagar |
| `get_payment` | ver uma cobrança e por onde ela passou |
| `simulate_test_payment` | confirmar uma cobrança de teste nas contas que confirmam pela API (veja [Testar](/testing)); exige chave de teste |
| `list_payments` | listar cobranças |
| `refund_payment` | devolver dinheiro |
| `cancel_payment` | cancelar uma cobrança ainda não paga |
| `create_pix_automatic` | criar uma assinatura: Pix Automático (QR Code de aprovação) ou cartão (cartão salvo, ou um link em que o cliente digita o cartão) |
| `list_pix_automatic` / `get_pix_automatic` | ver as assinaturas e os ciclos |
| `charge_pix_automatic` | cobrar um ciclo agora (valor variável, ou cartão atrasado) |
| `cancel_pix_automatic` | cancelar uma assinatura |
| `list_cards` | ver os cartões salvos (nunca o número) |
| `list_customers` | buscar clientes, com quantas compras e quanto pagaram |
| `list_disputes` | ver MED e chargebacks, com prazo |
| `get_dispute_proofs` | ver as provas de uma venda contestada e o dossiê |
| `submit_dispute_evidence` | responder uma contestação, nas contas que recebem a defesa pela API |
| `record_fulfillment` | registrar a entrega de uma venda (rastreio, acessos, nota): a prova que mais pesa numa contestação |
| `list_providers` | ver as contas conectadas e as taxas |
| `list_routing_rules` / `simulate_routing` | ver as regras e por qual conta uma venda passaria |
| `list_events` | ver o histórico de avisos (os mesmos dos webhooks) |
| `get_overview` | resumo de vendas, taxas e valor a receber |
| `get_balances` / `list_payouts` | ver saldos e saques (saques só saem pelo painel ou pela API) |
| `run_reconciliation` | conferir as vendas com as contas |

Os erros chegam em português, com o código do motivo (por exemplo `[missing_document]`), então o assistente sabe o que pedir para você.

> **Atenção:** com uma chave real, o assistente pode devolver dinheiro, cancelar assinaturas e responder contestações de verdade. A SuyPay pede para ele confirmar com você antes, mas prefira chaves de teste para explorar.
