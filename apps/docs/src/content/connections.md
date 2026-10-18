# Conectar contas

Em **Contas conectadas → Conectar conta**, escolha onde você recebe e cole as chaves de acesso. O Glok testa a conexão na hora e guarda as chaves com criptografia. Elas nunca voltam para a tela.

Cada conta conectada tem um **endereço de avisos**. É por ele que a conta conta ao Glok quando o cliente paga.

## Mercado Pago

1. No Mercado Pago, vá em **Suas integrações → Credenciais**.
2. Copie o **Access Token**. Para o modo de teste, use o que começa com `TEST-`.
3. Cole no Glok.

Os avisos são configurados sozinhos, então não precisa fazer mais nada.

## Asaas

1. No Asaas, vá em **Integrações → Chave de API** e gere uma chave.
2. Cole no Glok.
3. Em **Integrações → Webhooks**, crie um webhook com o **endereço de avisos** da conta (fica no menu ⋯ dela) e marque os eventos de cobrança e de Pix Automático.

> **Dica:** o Asaas sempre pede o CPF ou CNPJ do cliente.

## Efí Bank

1. Na Efí, vá em **API → Aplicações** e copie o **Client ID** e o **Client Secret**.
2. Para receber Pix, adicione também a sua **chave Pix** e o **certificado** (.p12, em API → Meus certificados).

Boleto e cartão avisam o Glok sozinhos. Para o Pix, cadastre o endereço de avisos no webhook da sua chave Pix, no painel da Efí.

## Stripe

1. No Stripe, vá em **Desenvolvedores → Chaves de API** e copie a **chave secreta**.
2. Em **Desenvolvedores → Webhooks**, adicione o endereço de avisos com os eventos `payment_intent.*`, `charge.refunded` e `charge.dispute.*`.

Pix e boleto pelo Stripe exigem uma conta Stripe no Brasil.

## Appmax

1. Na Appmax, vá no menu **API → Credenciais → Gerar credenciais**, escolha a loja e copie o **Client ID** e o **Client Secret**. O secret aparece uma vez só.
2. Cole no Glok.
3. Na aba **Webhooks** da mesma tela, escolha a loja, cole o endereço de avisos e marque os eventos de **Pedidos** e **Pagamentos**.

> **Dica:** a Appmax sempre pede e-mail e celular do cliente, e CPF ou CNPJ para boleto e cartão. Se faltar algum, o Glok pula a Appmax e usa a próxima conta.

## Woovi

1. Na Woovi, vá em **API/Plugins → Nova API** e copie o **AppID**. Para o modo de teste, crie a chave em `app.woovi-sandbox.com`.
2. Cole no Glok.
3. Em **API/Plugins → Novo webhook**, cadastre o endereço de avisos para os eventos de cobrança, de Pix Automático e de disputa.

A Woovi recebe só Pix, mas faz [Pix Automático](/pix-automatico) e avisa os [MED](/disputes).

## O que cada conta faz

| Conta | Pix | Boleto | Cartão | Pix Automático | Contestações | Parcelas |
|---|---|---|---|---|---|---|
| Mercado Pago | sim | sim | sim | | aviso | até 12x |
| Asaas | sim | sim | sim | sim | aviso | até 21x |
| Efí | sim | sim | sim | | | até 12x |
| Stripe | sim | sim | sim | | aviso e resposta | até 12x |
| Appmax | sim | sim | sim | | aviso | até 12x |
| Woovi | sim | | | sim | aviso e resposta | |

## Contas que pedem mais dados

Algumas contas não aceitam a venda sem certos dados do cliente. O Glok sabe disso: se faltar um dado que uma conta exige, ela é **pulada** (aparece como "Pulada" no histórico da cobrança) e a venda vai pela próxima.

| Conta | Pede sempre |
|---|---|
| Mercado Pago | e-mail; boleto também pede CPF/CNPJ e endereço |
| Asaas | CPF ou CNPJ |
| Efí | CPF ou CNPJ em boleto e cartão; no cartão, e-mail e celular |
| Stripe | no boleto, CPF/CNPJ, e-mail e endereço |
| Appmax | e-mail e celular; CPF ou CNPJ em boleto e cartão |

## Taxas

Ao conectar, coloque as taxas que você paga em cada conta. O Glok usa esses valores para escolher a mais barata, e a [conferência](/reconciliation) diária ajusta tudo com o valor real cobrado.

Para cada forma de pagamento, informe o percentual e o valor fixo. Se o contrato cobrar pelo menos um valor ou limitar a taxa a um teto, adicione a **taxa mínima** e a **taxa máxima**. Esses limites são opcionais e valem para qualquer conta conectada. O Glok estima a taxa como percentual mais valor fixo, respeitando os limites que você informou.

Em **Contas conectadas**, arraste as contas pela alça ao lado da posição para mudar a preferência. A conta no topo vem primeiro na regra **Minha preferência** e serve de desempate quando duas contas têm o mesmo custo. Pelo teclado, use as setas para cima e para baixo com a alça selecionada.
