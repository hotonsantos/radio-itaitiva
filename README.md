# Rádio Itaitiva 🍋

Rádio online nas cores do logo (verde limão taiti + azul-marinho), com **AutoDJ, propagandas, banners de clientes, eventos e painel de administrador** — tudo gerenciável e hospedado na Cloudflare.

## Duas versões neste repositório
- **branch `main`** — site estático (player + admin que salva no navegador). É o que está no ar via Cloudflare.
- **branch `cloud`** — versão completa **100% Cloudflare** (Worker + D1 + R2): upload de músicas/propagandas/banners pela aba Admin, toca 24h sozinha na nuvem, sem depender do PC.

## Arquitetura da versão cloud
```
public/index.html   → site + player + painel admin
src/worker.js       → API (login, upload, nowplaying, settings, banners, eventos) + servir áudio/imagem
migrations/         → schema do banco D1
wrangler.jsonc      → bindings: DB (D1), AUDIO (R2), ASSETS (site)
```

- **R2** (`radio-itaitiva-audio`) guarda os áudios e imagens.
- **D1** (`radio-itaitiva`) guarda programação, usuários, banners e eventos.
- **Worker** calcula "tocando agora" a partir da playlist + relógio, então todos os ouvintes ouvem o mesmo ponto (rádio ao vivo virtual).

## Rodar localmente
```bash
npx wrangler dev --port 8787
# abre http://127.0.0.1:8787  (admin em /#admin)
```

## Publicar na Cloudflare
```bash
# 1. criar o banco D1 e colar o database_id no wrangler.jsonc
npx wrangler d1 create radio-itaitiva
# 2. criar o bucket R2 (precisa do R2 habilitado na conta)
npx wrangler r2 bucket create radio-itaitiva-audio
# 3. aplicar o schema
npx wrangler d1 migrations apply radio-itaitiva --remote
# 4. publicar
npx wrangler deploy
```

**Primeiro acesso ao painel:** usuário `admin`, senha `itaitiva2026` (troque na aba Usuários).
