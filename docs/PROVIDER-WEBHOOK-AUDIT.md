# Provedores e webhooks — diagnóstico inicial

Este documento descreve o código, não uma validação das contas ou da VPS. Nenhuma credencial, webhook externo ou recurso de produção foi alterado. A conta Asaas usada para cobrança da Sarah é distinta das contas Asaas conectadas pelos lojistas.

## Inter e Efí Pix

- Em produção, Inter e Efí Pix usam receptor mTLS dedicado quando `WEBHOOK_MTLS_URL_*` e o segredo de encaminhamento estão configurados. O receptor valida o certificado do cliente e assina a requisição interna. A API valida essa assinatura e consulta a cobrança no provedor antes de aplicar o estado.
- Sem esse receptor, a leitura de uma cobrança pendente pode consultar o banco após 20 segundos; Redis limita a uma consulta por pagamento a cada 25 segundos. Esse limite é por pagamento, não por conta: muitas cobranças abertas ainda podem gerar muitas requisições.
- O modo é decidido pela configuração global do ambiente, **não pela confirmação de cadastro em cada conta**. O registro automático acontece ao conectar/atualizar a conta ou pela rota de sincronização. Configurar o receptor global antes de conferir cada chave Pix pode desabilitar o fallback para contas existentes sem webhook funcional.
- Não remover o fallback nem ativar receptor em produção apenas por editar variáveis. Antes, testar mTLS e encaminhamento com a cadeia oficial e acesso direto protegido; verificar URL cadastrada para cada chave, permissões, recebimento de eventos e recuperação após falhas. Contas diferentes podem compartilhar uma chave Pix e o cadastro remoto pode substituir outro webhook; inventariar antes de alterar.
- Em modo webhook, a Sarah ainda faz consulta autenticada para confirmar cada evento. Isso não é polling contínuo e é uma proteção importante; não eliminá-la apenas para reduzir chamadas.
- O processamento de lotes Pix agora autentica o corpo original e processa cada recebimento. Se uma etapa falhar, retorna erro para permitir nova entrega; atualizações financeiras existentes devem ser idempotentes.

## Outros provedores

| Provedor | Comportamento observado no código | Atenção |
|---|---|---|
| Asaas dos lojistas | Token opcional do provedor e consulta autenticada da cobrança; não usa a conta de cobrança da Sarah. | Confirmar token e eventos configurados por conta; preservar integrações existentes. |
| Mercado Pago | Segredo opcional; se o cabeçalho de assinatura estiver presente, é verificado; pagamento é consultado na API. | Quando há segredo mas o cabeçalho falta, a implementação ainda aceita o aviso via URL privada. Avaliar distinção entre Webhooks e IPN legado antes de endurecer, para não interromper notificações. |
| Stripe | Verifica assinatura quando o segredo está configurado; pagamentos são consultados na API. | Há caminhos de disputa que usam dados do evento; auditar contas sem segredo. Aceitar múltiplas assinaturas `v1` na rotação e validar timestamp foi corrigido nesta etapa. |
| Pagar.me, PagBank, Appmax | URL privada por conta e consulta ao provedor antes de atualizar pagamentos. | Examinar autenticação, eventos e os campos adicionais usados por cada adaptador; não assumir que todos são assinados. |
| AbacatePay | URL privada e segredo opcional; consulta a cobrança no provedor. | Conferir que o segredo e os eventos estejam configurados na conta. |
| Woovi | Verifica assinatura do provedor ou HMAC conforme o formato. | Conferir eventos de pagamento, devolução e disputas em sandbox. |
| Efí | Pix usa mTLS quando disponível; boleto/cartão usam notificação consultada na API. | A entrega Pix em lote precisa processar todos os itens; corrigida nesta etapa. |
| Sandbox | Provedor de teste próprio. | Não prova conectividade ou configuração de provedores reais. |

## Próximas etapas

1. Projetar estado **por conta e chave Pix**, persistente, para registro e saúde do webhook; não inferir entrega garantida só pela presença de variáveis. Preservar fallback durante a transição.
2. Projetar reconciliação limitada para eventos perdidos, com backoff, orçamento por conta, métricas e alertas. Não criar cobrança, saque ou duplicar operação ao testar.
3. Investigar fila durável de entrada, idempotência, tamanho dos lotes e respostas rápidas: retornar sucesso antes de persistir o trabalho pode perder pagamentos; processar todo lote de modo síncrono pode exceder timeout.
4. Confirmar, para cada provedor, assinatura, eventos, rotação, duplicidade, ordem, reenvio e falhas com documentação oficial e testes isolados. Este inventário é inicial, não uma auditoria completa.
5. Testar o encaminhador mTLS e contas no sandbox apropriado antes de planejar qualquer mudança de produção. Não expor portas, mudar o Tunnel ou cadastrar webhooks reais sem autorização e revisão.

## Alternativas investigadas em 2026-12-09

- [Oracle Always Free](https://docs.oracle.com/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm): um Flexible Load Balancer de 10 Mbps, uma franquia de VMs e 10 TB/mês de saída são documentados. O balanceador termina mTLS, mas [backends com IP público exigem NAT Gateway](https://docs.oracle.com/en-us/iaas/Content/Balance/Tasks/managingbackendservers.htm). Custo e disponibilidade da composição completa, SNI, validação TLS do backend Cloudflare, saúde e autenticação do encaminhamento continuam sem comprovação. Um header estático não substitui sem análise a assinatura HMAC atual. O limite OCI disponível não comprova preço zero nem capacidade de provisionamento.
- VM Oracle Always Free com receptor próprio é uma alternativa tecnicamente plausível, mas é outro servidor, depende de capacidade e operação, e [instâncias ociosas podem ser retomadas pela Oracle](https://docs.oracle.com/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm). Requer proteção de rede, certificados, revogação, monitoramento e recuperação. Não há garantia de disponibilidade apenas por ser gratuita.
- [Cloudflare mTLS com CA externa](https://developers.cloudflare.com/ssl/client-certificates/enable-mtls/) exige Enterprise segundo a documentação. O mTLS gratuito com CA gerenciada pela Cloudflare não confirma compatibilidade com certificados dos bancos. Workers mTLS de saída não é equivalente ao mTLS de entrada.
- A [Efí](https://dev.efipay.com.br/docs/api-pix/webhooks/) publica cadeias separadas para produção e homologação, testa recusa sem certificado e aceitação com certificado e permite uma única URL por chave Pix; também documenta reenvio por até 30 dias sob condições. A cadeia e os requisitos de autenticação de entrada do Inter ainda precisam de confirmação oficial; não usar os certificados de saída do lojista como se provassem a identidade do banco.
- Consulta OCI autenticada somente de leitura: região configurada São Paulo, um domínio de disponibilidade, nenhum balanceador, VCN ou instância não terminada no compartimento raiz. Nenhum recurso criado. O receptor local agora respeita `WEBHOOK_BIND_HOST`, com teste de inicialização em loopback; isso não valida mTLS dos bancos nem integração com a API.
