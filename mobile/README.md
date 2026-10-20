# App SuyPay (Android e iOS)

O app abre o painel (`dash.suypay.com`) e acrescenta o que só um app faz: **notificação de cada venda**, com som e com o celular bloqueado, pelo Firebase Cloud Messaging nos dois sistemas. Cada mudança no painel já aparece no app, sem publicar versão nova na loja.

Por que Capacitor e não Tauri: o Tauri 2 roda no celular, mas não tem notificação remota (push) pronta; seria preciso escrever o código nativo de FCM e APNs à mão. O Capacitor tem o plugin `@capacitor-firebase/messaging`, que entrega o token FCM também no iOS, então o servidor tem um jeito só de mandar.

```
capacitor.config.ts   endereço do painel, domínios liberados, splash, notificações
www/index.html        a tela "Sem conexão" (o app sem internet)
assets/               ícone e splash (gerados para cada tamanho no build)
scripts/native.mjs    cria android/ ou ios/ e aplica o que difere do modelo do Capacitor
```

`android/` e `ios/` não ficam no git: o GitHub Actions gera de novo a cada build (`.github/workflows/mobile.yml`).

## Uma vez só

1. **Firebase**: crie um projeto, adicione um app Android (`com.suypay.app`) e um iOS (`com.suypay.app`). Baixe `google-services.json` e `GoogleService-Info.plist`.
2. **iOS**: no Apple Developer, crie uma chave APNs (.p8) e suba em Firebase › Configurações do projeto › Cloud Messaging.
3. **Servidor** (Vercel, projeto da API): uma conta de serviço do Firebase com o papel *Firebase Cloud Messaging API Admin*, em `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL` e `FCM_PRIVATE_KEY`. Sem elas o app funciona, só não avisa.
4. **GitHub** (Settings › Secrets and variables › Actions): os segredos listados no topo de `.github/workflows/mobile.yml`. Os dois arquivos do Firebase podem ir como texto ou base64.
   - Android assinado: um keystore (`keytool -genkey -v -keystore suypay.jks -alias suypay -keyalg RSA -keysize 2048 -validity 10000`) em base64, mais as senhas.
   - Google Play: a conta de serviço com acesso ao app no Play Console. O primeiro AAB precisa ser enviado à mão no console.
   - iOS assinado: o certificado *Apple Distribution* (.p12, base64), o perfil *App Store* do `com.suypay.app` com Push Notifications ligado, e o Team ID.
   - TestFlight: uma chave da App Store Connect API (.p8 em base64, Key ID e Issuer ID).

## Builds

- Todo push em `mobile/` gera um APK de teste e um build do simulador iOS (artefatos do workflow), mesmo sem segredos.
- Com os segredos de assinatura, sai o APK e o AAB assinados e o `.ipa`.
- Uma tag `mobile-v1.2.0` (ou **Run workflow** com "Enviar para os testes das lojas") manda o AAB para o teste interno do Play e o `.ipa` para o TestFlight.

## Rodar no seu computador

```bash
cd mobile
npm ci
npm run android          # cria android/ e sincroniza; abra com: npx cap open android
SUYPAY_DASH_URL=http://10.0.2.2:5173/app npm run android   # painel local no emulador
```

Coloque `google-services.json` e `GoogleService-Info.plist` em `mobile/native/` (ignorados pelo git) para receber notificações num build local.
