# Rádio Itaitiva 🍋

Site/player da Rádio Itaitiva — tema nas cores do logo (verde limão taiti + azul-marinho).
Site estático hospedado no **Cloudflare Pages** (deploy automático a cada push).

## Estrutura
- `index.html` — player completo (play/pause, volume, visualizador, tocando agora, histórico, grade, pedidos)
- `logo.png` — logo da rádio

## Conectar o stream real
No topo do `<script>` em `index.html`, edite:
```js
const CONFIG = {
  streamUrl: "https://stream.suaradio.com/radio.mp3", // Icecast/AzuraCast
  nowPlayingApi: "https://suaradio.com/api/nowplaying" // tocando agora
};
```

## Deploy
Cloudflare Pages conectado a este repositório. Build command: (vazio) · Output: `/`.
