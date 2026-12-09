---
name: sarah-session-recovery
description: Como retomar o trabalho da Sarah depois de uma sessão encerrada, Signal 9 ou troca de agente. Use no início de qualquer sessão que continue uma evolução em andamento.
---

# Sarah — recuperação de sessão

## Ordem de leitura

1. `AGENTS.md`
2. `docs/PROGRESS.md` (estado atual, próxima tarefa, arquivos alterados)
3. `docs/DECISIONS.md` (decisões que não devem ser revertidas)
4. `docs/ROADMAP.md` (fase e entregas)
5. `docs/PAGES-AUDIT.md` (checklist por página)
6. `docs/MANUAL-QA.md` (o que aguarda validação humana)
7. `docs/TERMUX.md` e `docs/RECOVERY.md`
8. `design/DESIGN.md`, `design/MOTION.md`, `design/LOGO.md` antes de tocar em UI.

## Verificação do ambiente

```bash
git status --short --branch
git log --oneline -5
cat /tmp/opencode/sarah-dev.pid 2>/dev/null
ps -p "$(cat /tmp/opencode/sarah-dev.pid 2>/dev/null)" -o pid,etime,args 2>/dev/null
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:5173/ --max-time 3
```

- Não reverter alterações não commitadas: podem ser trabalho do proprietário ou da sessão anterior.
- Não apagar arquivos novos sem entender a origem.
- Se o servidor estiver de pé, reutilize. Se não, suba `npm run dev` em background e registre o PID.
- Se faltar `.env`, registre o bloqueio; não invente credenciais nem use o banco de produção.

## Antes de continuar

- Atualize `docs/PROGRESS.md` com o objetivo da nova sessão.
- Confirme em `docs/MANUAL-QA.md` se a etapa anterior foi validada pelo proprietário. Se não foi, não avance por cima dela.
- Leia a skill da área (`sarah-dashboard`, `sarah-admin`, `sarah-checkout`, etc.).

## Ao encerrar uma etapa

Atualize, nesta ordem: `docs/PROGRESS.md`, `docs/PAGES-AUDIT.md`, `docs/MANUAL-QA.md`, `docs/DECISIONS.md` (se houve decisão). Informe URL, o que mudou e o que observar. Não declare validação visual sem o proprietário.
