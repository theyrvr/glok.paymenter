# Sarah — validação manual

> A validação visual é feita pelo proprietário. O agente prepara o roteiro e registra o resultado. Nunca declarar uma tela validada sem confirmação humana.

## Estado do ambiente

- Servidor oficial: **não disponível** em 2026-12-07 (`.env` ausente; `DATABASE_URL` obrigatório).
- Prévia estática do site: `http://127.0.0.1:4173` (build de `apps/web`, sem API/login).
- Login, painel, admin e checkout dependem de uma API com banco/Redis/GitHub; não há como validá-los neste ambiente sem `.env`.
- Nenhuma validação visual foi feita nesta sessão.

## Fila de validação

| Data | Página | URL | O que observar | Status | Observação |
|---|---|---|---|---|---|
| 2026-12-07 | Landing | `http://127.0.0.1:4173/` | ordem das seções, nova seção Planos, tema, 390px | aguardando | prévia estática; sem API |
| 2026-12-07 | Preços | `http://127.0.0.1:4173/precos` | três planos, mensal/anual, comparação, FAQ, CTA, 390px | aguardando | prévia estática; CTA autenticado não testável |
| 2026-12-07 | Dashboard | `/app/:org` | shell, hierarquia, tabelas, mobile | bloqueado | exige login e banco |
| 2026-12-07 | Admin | `admin.localhost:5173` | shell, tabelas, permissões | bloqueado | exige login e banco |
| 2026-12-07 | Checkout | `checkout.localhost:5173/:id` | confiança, métodos, estados | bloqueado | exige cobrança real/teste |
| 2026-12-09 | Carteira | `https://dash.sarah.rest/<empresa>/wallet` | aviso de indisponibilidade, sem saldo, saques ou contratação; temas e celular | bloqueado | mudança local ainda não implantada; depende de login e API |
| 2026-12-09 | Planos | `/` e `/precos` | aviso de contratação indisponível, FAQ e links dos planos; temas e celular | aguardando | mudanças locais ainda não implantadas; prévia anterior não foi atualizada |
| 2026-12-09 | Legal | `/carteira`, `/termos`, `/privacidade` | indisponibilidade da Carteira e distinção das contas conectadas | aguardando | revisão visual e jurídica pendentes; mudanças locais não implantadas |
| 2026-12-10 | Acesso por e-mail | `https://dash.sarah.rest/login` | Turnstile, cadastro, recebimento e confirmação de e-mail, login, recuperação, foco e celular; GitHub continua disponível | aguardando | implantado; fluxo real e recebimento em caixa não confirmados |

## Roteiro padrão

Ao concluir uma etapa, informe:

1. O que mudou, em uma frase.
2. URLs exatas.
3. O que observar (hierarquia, valores, estados, mobile, tema, foco, copy).
4. O que não foi validado.
5. Que a próxima etapa aguarda resposta.

Depois registre aqui com status `aguardando`, `aprovado`, `ajustar` ou `bloqueado`.

## Histórico

- 2026-12-07 — ambiente diagnosticado; sem `.env`, validação visual bloqueada. Nenhuma captura ou teste de navegador foi executado.
