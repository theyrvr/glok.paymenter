# Sarah — Termux

## Ambiente

- Android/Termux, Node 22.12, npm 10.9.
- O repositório pode ser acessado por `/data/data/com.termux/files/home/glok.paymenter` ou `/root/glok.paymenter` (mesmo conteúdo).
- Processos de outros projetos (por exemplo `/root/sarah`) não pertencem a esta Sarah. Não encerrar.

## Proibido

Playwright, Puppeteer, Selenium, Chromium/Chrome headless, browser automation, screenshots automatizados, Lighthouse local, instalação de navegador, vários builds/testes em paralelo, `pkill node`, `killall`, Postgres/Redis locais.

## Servidor

```bash
# verificar
cat /tmp/opencode/sarah-dev.pid 2>/dev/null
ps -p "$(cat /tmp/opencode/sarah-dev.pid 2>/dev/null)" -o pid,etime,args 2>/dev/null
curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:5173/ --max-time 3

# iniciar (quando .env existir)
nohup npm run dev > /tmp/opencode/sarah-dev.log 2>&1 & echo $! > /tmp/opencode/sarah-dev.pid

# reiniciar SOMENTE esta instância
kill "$(cat /tmp/opencode/sarah-dev.pid)" 2>/dev/null
```

- Porta padrão: `5173`.
- Hosts: `localhost:5173` (site/painel em `/app`), `dash.localhost:5173`, `docs.localhost:5173`, `admin.localhost:5173`, `api.localhost:5173`, `checkout.localhost:5173`.
- Backend sem hot reload: reiniciar após editar `server/`.
- Vault: `vault/.env` e porta 8788, no mesmo processo quando configurado.

## Estado atual do ambiente (2026-12-07)

- **`.env` ausente.** O backend falha ao iniciar com `Missing env var DATABASE_URL`.
- Sem `.env`, não há login GitHub, sessão, banco ou dados reais.
- O servidor oficial `npm run dev` não sobe. A prévia estática do site está em `http://127.0.0.1:4173` (`npm run start:web`, PID em `/tmp/opencode/sarah-web.pid`).
- Não criar `.env` com credenciais inventadas nem usar o banco de produção.
- Para validar o painel/admin, o proprietário precisa fornecer um `.env` de desenvolvimento seguro ou validar em ambiente próprio.

## Comandos leves

```bash
npm run typecheck -w apps/web
npm run typecheck -w apps/admin
npm run typecheck -w apps/docs
npm run docs:check
```

Não rodar todos em paralelo. Build completo só quando necessário.
