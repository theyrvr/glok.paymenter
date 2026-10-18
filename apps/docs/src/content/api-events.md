# Avisos e relatórios

Tudo o que acontece com uma cobrança vira um evento. Os eventos podem ser lidos pela API ou recebidos no seu sistema por [webhooks](/webhooks).

## Rotas

| | Rota | |
|---|---|---|
| `GET` | `/events` | tudo que aconteceu |
| `GET` / `POST` | `/webhook-endpoints` | endereços de aviso |
| `GET` | `/analytics/overview` | resumo do período (`?start=&end=`) |
| `POST` | `/reconciliation-runs` | conferir um período |

## Conferir um período

Veja [Conferência](/reconciliation) para o que é comparado e como rodar fora do horário.
