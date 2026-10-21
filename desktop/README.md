# SuyPay para computador (Windows e Linux)

Uma janela no próprio painel (`dash.suypay.com`), sempre atualizado como o app do celular (`mobile/`). O que só o
app de computador faz fica em `main.cjs`:

- **Login pelo navegador**: o GitHub abre no navegador do sistema e volta para uma porta em `127.0.0.1` que o app
  abre só para isso (PKCE, `server/routes/auth.ts`). Uma conta nova não é criada por aqui: o cadastro é pelo site.
- **Avisos de venda** do painel viram notificações do sistema quando a janela está em segundo plano. No Windows,
  fechar a janela deixa o app na bandeja e os avisos continuam chegando.
- **Atualização sozinha** (electron-updater) a partir do R2, onde `.github/workflows/desktop.yml` publica. Procura de
  hora em hora, baixa sozinha e instala quando a janela fica de lado (na bandeja, minimizada ou atrás de outra por um
  minuto). Quem está usando recebe a opção de reiniciar já. O .deb só atualiza quando o app fecha (o sistema pede senha).
- **Barra de cima própria** (`titlebar.html`): minimizar, maximizar e fechar nas cores do painel, no lugar da barra do
  Windows/Linux. O painel fica numa vista separada logo abaixo dela, então nada do painel passa por baixo da barra.
- **Status no Discord**: "Jogando SuyPay · Cuidando das vendas · Pagamentos". Mostra só a tela aberta, nunca nome de
  empresa ou valor. Dá para desligar no ícone da bandeja.

O painel só enxerga as funções de `preload.cjs`; Node e o sistema de arquivos ficam fora do alcance dele. Só o painel
e a API abrem na janela. O resto vai para o navegador.

## Discord

O Discord só mostra status para uma *aplicação* registrada nele. O nome dela é o que aparece em "Jogando …". O ID
dessa aplicação é público (não é senha), mas sem ele o Discord recusa a conexão. Não há como mostrar status sem
um ID. Usar o ID da aplicação de outra pessoa mostraria o nome dela.

1. https://discord.com/developers/applications › **New Application** › nome **SuyPay**.
2. Copie o **Application ID** (General Information).
3. Já está em `package.json` › `suypay.discordClientId` (1562201470718443551). Para trocar sem mexer no código:
   GitHub › Settings › Secrets and variables › Actions › **Variables** › `DISCORD_CLIENT_ID`.

A imagem vem de `https://www.suypay.com/app-icon-512.png`. Não precisa subir nada no portal do Discord.

## Rodar e gerar

```sh
npm install
npm start                       # abre dash.suypay.com (SUYPAY_DASH_URL muda o endereço)
npm run dist:win                # instalador .exe em dist/
npm run dist:linux              # AppImage e .deb em dist/
```

Sem certificado de assinatura, o Windows SmartScreen pergunta na primeira vez (Mais informações › Executar assim
mesmo). Com um certificado, basta definir `CSC_LINK` e `CSC_KEY_PASSWORD` no workflow.
