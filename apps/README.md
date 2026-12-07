# Site, desktop e mobile

O frontend fica em um só lugar (`web/`) e é publicado como site (GitHub Pages), empacotado com o
Electron (desktop) e com o Capacitor (mobile).

- **Camadas INPE:** o mapa consome ao vivo o WMS do Programa Queimadas (`https://data.inpe.br/queimadas/geoserver/ows`).
- **Análise ICFF:** o cálculo roda no navegador (`web/js/icff.js`), sem servidor. Os arquivos do usuário não saem do
  aparelho. O resultado é o mesmo do `/processar` do `app.py` (Flask), que continua disponível como versão de referência.

```text
apps/
├── web/                     # Fonte única do frontend: edite aqui
│   ├── index.html
│   ├── css/style.css
│   └── js/
│       ├── camadas-wms.js   # Gerado do GetCapabilities (não edite à mão)
│       ├── config.js        # URL do WMS
│       ├── mapa.js          # Leaflet + camadas WMS + GetFeatureInfo
│       ├── icff.js          # Cálculo do ICFF (porte do app.py)
│       ├── analise.js       # Aba de análise: lê os arquivos e mostra o resultado
│       └── main.js          # Liga a interface
├── desktop/                 # Electron (main.js); web/ é cópia gerada
├── mobile/                  # Capacitor (capacitor.config.json, android/); www/ é cópia gerada
├── site/                    # Cópia gerada para o GitHub Pages (não versionada)
└── scripts/sincronizar-web.mjs
```

## Primeira vez

```bash
npm install --prefix apps/web
npm install --prefix apps/desktop
npm install --prefix apps/mobile
```

## Atualizar o catálogo de camadas

O catálogo é lido do GetCapabilities do INPE. Rode de novo quando o INPE publicar camadas novas:

```bash
python scripts/gerar_catalogo_wms.py
```

## Site (GitHub Pages)

Cada push na `main` que mexe em `apps/web/` publica o site pelo workflow `.github/workflows/pages.yml`.
Para testar localmente antes:

```bash
node apps/scripts/sincronizar-web.mjs site
python -m http.server 8765 --directory apps/site   # abra http://127.0.0.1:8765
```

## Desktop (Electron)

```bash
cd apps/desktop
npm start          # copia web/ e abre a janela
npm run dist       # gera o instalador em dist/ (AppImage no Linux)
```

## Mobile (Capacitor / Android)

Precisa do Android Studio (traz o Java/Gradle necessários para o build).

```bash
cd apps/mobile
npm run android    # copia web/, sincroniza e abre o projeto no Android Studio
```

No Android Studio, rode no emulador ou no celular (botão ▶) ou gere o APK em *Build → Build APK(s)*.

iOS: `npx cap add ios` e `npm run ios` só funcionam no macOS com o Xcode.

## Observações

- Camadas com dimensão de tempo aceitam data entre o mínimo e o máximo do catálogo; em dias sem
  imagem o INPE devolve a camada vazia.
- Datas nos CSVs podem vir como `AAAA-MM-DD`, `AAAA/MM/DD` (com ou sem hora) ou `DD/MM/AAAA`.
  O Flask lê `DD/MM/AAAA` como mês/dia (padrão do pandas); o site lê no padrão brasileiro.
