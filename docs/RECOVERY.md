# Sarah — recuperação após interrupção

## Se a sessão caiu (Signal 9, Android, timeout)

1. Leia `docs/PROGRESS.md` inteiro.
2. `git status --short --branch` e `git log --oneline -5`.
3. Verifique se o processo do servidor existe:
   ```bash
   cat /tmp/opencode/sarah-dev.pid 2>/dev/null
   ps -p "$(cat /tmp/opencode/sarah-dev.pid 2>/dev/null)" -o pid,etime,args 2>/dev/null
   curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:5173/ --max-time 3
   ```
4. Reutilize o servidor se estiver de pé. Se caiu, suba de novo com `npm run dev` (se `.env` existir).
5. Leia `docs/MANUAL-QA.md`: não avance por cima de uma etapa aguardando validação.
6. Leia a skill da área antes de editar.
7. Atualize `docs/PROGRESS.md` com “Sessão retomada em …” antes de continuar.

## O que não fazer

- Não reverter alterações não commitadas.
- Não apagar arquivos não rastreados sem investigar.
- Não rodar build/migração/teste destrutivo para “ver no que dá”.
- Não iniciar navegador.
- Não usar credenciais de produção.
- Não encerrar processos de outros projetos.

## Se o servidor não sobe

- Verifique `/tmp/opencode/sarah-dev.log`.
- `Missing env var DATABASE_URL` significa `.env` ausente: registre o bloqueio em `PROGRESS.md` e peça ao proprietário um `.env` de desenvolvimento seguro.
- Não crie `.env` com valores falsos para “resolver”.
- Alternativa temporária: servir apenas o site público via Vite, deixando claro que login/painel não funcionam.

## Se uma alteração quebrou a UI

- Identifique o menor commit/arquivo.
- Reverta **somente** a alteração suspeita, preservando o restante.
- Registre a causa em `DECISIONS.md` se for uma regra nova.

## Continuidade de escopo

O trabalho é dividido em fases (`ROADMAP.md`). Uma fase visual só termina quando o proprietário valida. A próxima sessão deve continuar de onde parou, não reiniciar o projeto.
