---
name: sarah-termux-safety
description: Restrições obrigatórias do ambiente Termux/Android da Sarah. Use antes de rodar testes, builds, servidores, screenshots, instalar dependências ou executar qualquer processo pesado. Evita Signal 9 e perda de trabalho.
---

# Sarah — segurança no Termux

## Proibido

- Playwright, Puppeteer, Selenium, Chromium/Chrome headless, browser automation, Browser MCP.
- Screenshots automatizados, Lighthouse local, ferramentas que iniciem navegador.
- Instalar navegador para teste.
- Builds completos repetidos, instalação de dependências, lint, typecheck e múltiplos subagentes ao mesmo tempo.
- `pkill node`/`killall` ou encerrar processos de outras sessões.
- Subir Postgres/Redis locais.
- Rodar migração, teste destrutivo ou cobrança real sem confirmar o alvo.

## Regras

- **Um processo pesado por vez.** Se o dev server está de pé, não rode build completo em paralelo.
- Prefira leitura, `grep`, typecheck pontual e requisições HTTP leves.
- O servidor de desenvolvimento oficial é `npm run dev` (um processo, uma porta; backend sem hot reload).
- Antes de iniciar, verifique se já existe instância e reutilize. Não crie servidores duplicados.
- Se precisar reiniciar, encerre **somente** o PID da instância da Sarah (guarde em `/tmp/opencode/sarah-dev.pid`) e suba de novo com a mesma configuração.
- Não aumentar heap do Node indiscriminadamente.
- Não alterar configurações do Android, permissões ou segurança do sistema.
- Se o processo morrer, registre em `docs/PROGRESS.md` e recupere com `docs/RECOVERY.md`.

## Validação permitida

- `npm run typecheck` (uma vez, quando necessário; prefira por workspace).
- `npm run build` apenas quando a etapa exigir, e nunca junto de outro processo pesado.
- `curl` local para status HTTP.
- Leitura de código, análise estática simples.
- `npm run docs:check` quando alterar docs.

## Validação visual

É **manual**, feita pelo proprietário. Nunca simular screenshot, Lighthouse, teste visual ou “aprovado” sem validação humana registrada.
