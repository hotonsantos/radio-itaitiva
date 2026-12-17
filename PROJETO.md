# 📻 Rádio Itaitiva — Contexto do Projeto

> Documento vivo de contexto. Serve para **retomar o trabalho do zero** caso o chat feche
> ou o PC desligue. Atualizar sempre que algo importante mudar.
> Última atualização: **16/12/2026** — build atual **cloud-v37**.

---

## 1. O que é
Site de **rádio online** da **Rádio Itaitiva**, com tema cítrico (verde-limão).
Toca música 24h de forma **sincronizada ("ao vivo virtual")** direto no navegador do
ouvinte — sem servidor de streaming externo — e tem um **painel Admin** completo para
gerenciar músicas, propagandas, programação, notícias, eventos, banners e redes sociais.

## 2. Onde está hospedado (contas e endereços)
| Item | Valor |
|---|---|
| **Site no ar** | https://radio-itaitiva.ln-gestao.workers.dev |
| **GitHub** | https://github.com/hotonsantos/radio-itaitiva (público) |
| **Branch de trabalho** | `cloud` ⚠️ (NÃO é a `main`; a `main` está desatualizada) |
| **Conta GitHub** | hotonsantos |
| **Conta Cloudflare** | hotonsantos@gmail.com (wrangler logado via OAuth) |
| **Account ID Cloudflare** | 568694e0daa6d3abf5f8790ce6606eb2 |
| **Worker** | `radio-itaitiva` |
| **D1 (banco)** | database_name `radio-itaitiva` · id `1fb9c386-5e4c-4840-a885-c4a5de2ef8a4` · binding `DB` |
| **R2 (áudios/imagens)** | bucket `radio-itaitiva-audio` · binding `AUDIO` |
| **Assets (site estático)** | binding `ASSETS` (serve a pasta `public/`) |

> O nome técnico interno (D1/R2) contém "itaitiva"; isso é só identificador, ninguém vê.

## 3. Estrutura dos arquivos
```
radio-itaitiva/
├─ public/
│  ├─ index.html   ← APP INTEIRO (HTML+CSS+JS num arquivo só, ~1800 linhas)
│  ├─ logo.png     ← logo da rádio
│  ├─ og-cover.png ← capa 1200×630 p/ compartilhamento (WhatsApp/redes)
│  └─ manifest.json← PWA (app instalável)
├─ src/
│  └─ worker.js    ← backend: API + D1 + R2 + serve o site (~490 linhas)
├─ wrangler.jsonc  ← config do Worker (bindings)
└─ PROJETO.md      ← este documento
```
- **Marcador de build:** comentário `<!-- build: cloud-vN -->` na **linha 2** do `index.html`.
  Subir o N a cada deploy ajuda a confirmar que a versão nova foi publicada.
- **Roteamento (SPA por hash):** `#admin`, `#creditos`, `#noticia=<id>`, `#prog=<id>` e
  público (padrão).

## 4. Como mexer e publicar (comandos)
Rodar sempre de dentro de `C:/Users/hotim/radio-itaitiva`. Ambiente recomendado:
```bash
export WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
```
| Ação | Comando |
|---|---|
| **Publicar (deploy)** | `npx --yes wrangler@4 deploy` |
| **Conferir login** | `npx --yes wrangler@4 whoami` |
| **Consultar/alterar banco** | `npx --yes wrangler@4 d1 execute radio-itaitiva --remote --command "SELECT ..."` (add `--json` para saída parseável) |
| **Checar sintaxe do worker** | `node --check src/worker.js` |
| **Salvar no Git** | `git add -A && git commit -m "..." && git push origin cloud` |

Fluxo de uma mudança: editar `public/index.html` e/ou `src/worker.js` → `node --check` →
subir o build marker → `wrangler deploy` → testar no navegador → `git push origin cloud`.

## 5. Acesso ao Admin
- URL: adicionar **`#admin`** no fim do endereço do site.
- Usuários existentes: **`admin`** e **`itaitiva`** (ambos Administrador).
- A **senha é de posse do dono** (não fica guardada neste documento por segurança — repo é público).
- `admin` é conta protegida: ninguém pode excluí-la.
- No Admin dá para: trocar a própria senha, cadastrar/editar usuários.

## 6. Funcionalidades já construídas
- **Player "ao vivo virtual"**: todas as faixas tocam em sequência sincronizada pelo relógio
  (todo mundo ouve o mesmo ponto). Áudio real vem de `/audio/<id>` (R2).
- **AutoDJ**: toca o acervo geral com **propaganda a cada N músicas**.
- **Upload** (Admin): músicas e propagandas (vários arquivos de uma vez), com **status de
  licença** por faixa (própria / CC / ECAD) para controle de direitos.
- **Programação** (`#admin` → 🗓): criar programa com **horário, nome, locutor**; cada programa
  abre **sua própria página** (`#prog=<id>`) onde se **sobem as músicas e propagandas DELE**
  (coluna `program` na tabela — separado do acervo geral). Botão **"Entrar no ar agora"** troca
  o AutoDJ pela sequência do programa (em loop); "Voltar ao AutoDJ" retoma.
- **Notícias**: sistema de publicar matéria (foto, categoria, título, resumo, texto, autor,
  data/hora). Categorias: Últimas, Ocorrências Policiais, Anhanguera, Esporte, Política,
  Goiás e Região, Economia, Saúde, Mundo. Card na home abre página de leitura; editar/excluir no Admin.
- **Eventos** e **Banners/propaganda visual** (slots: `destaque`, `patrocinador`, `instagram`).
- **Intro (splash)**: abertura cítrica com limões/folhas caindo que seguem o mouse + botões
  "Acessar a rádio" / "Entrar no site".
- **YouTube (automático)**: card na home com os **3 últimos vídeos** do canal (@RadioItaitiva).
  Endpoint `/api/youtube` com **cache de 30 min** e **proxy de reserva** (allorigins→rss2json),
  porque o YouTube bloqueia IPs de servidor; nunca sobrescreve vídeos bons com vazio.
- **Instagram (manual)**: em Admin → Redes sobe até 3 posts (imagem + link). Perfil: `radioitaitivafm`.
- **Ouvintes reais**: contador "conectados agora" é **presença real** via heartbeat
  (`/api/ping`, tabela `presence`), não mais número simulado. Conta abas abertas nos últimos 45s
  e separa quem está de fato com o áudio tocando (`playing`).
- **Pedidos de música / alô**: o formulário "Mande seu alô / pedido" da home salva no banco
  (tabela `requests`, `POST /api/request` público). No Admin, aba **📨 Pedidos** lista tudo com
  badge de pendentes; dá para **marcar como lido** e **excluir**, e "Limpar os lidos" em massa.
- **Página de créditos** das músicas (licenças/atribuições).
- **Programação que entra no ar por horário**: fora de um programa ativado manualmente, a grade
  destaca sozinha o bloco "NO AR" e o "a seguir" conforme o **relógio de Brasília** (`America/Sao_Paulo`).
- **Pedidos com cidade + atalho WhatsApp**: o formulário aceita a cidade do ouvinte; se houver
  número salvo em Admin → Redes, aparece botão para mandar o pedido também pelo WhatsApp (`wa.me`).
- **Métricas no Admin** (aba Banners): ouvintes agora, **pico de ouvintes**, total de **impressões**
  e **cliques** dos banners, e CTR por banner. Rastreio: `/api/banner-view` (1x por sessão) e
  `/api/banner-click` (via `sendBeacon`). Pico guardado em `settings` chave `peak`.
- **Otimização de imagens**: banners, posts de Instagram e fotos de notícia são reduzidos/convertidos
  para WebP no navegador antes do upload (economia de espaço no R2).
- **Compartilhamento (Open Graph)**: capa `og-cover.png` (1200×630) aparece ao colar o link no
  WhatsApp/redes (`twitter:card = summary_large_image`).
- **Giro de Notícias (Brasil 61)**: na home, bloco com 3 notícias por vez **rodando a cada 8s** (até 12
  no rodízio, mais recentes primeiro), puxadas do feed gratuito e de **livre reprodução** da agência
  Brasil 61 (RSS `https://brasil61.com/rss`). Cada card ganha **selo de categoria**: 💰 Economia (dólar/
  câmbio/indicadores), 🎲 Loteria, 📡 Brasil Antenado, 📰 Notícias. O Worker busca, classifica, separa
  a previsão do tempo em bloco próprio e guarda em **cache de 30 min** (`settings` chave `b61cache`;
  `?fresh=1` força atualização imediata); o navegador só recebe um JSON leve. Crédito "Fonte: Brasil 61".
  ⚠️ Só **texto/imagem** é livre; os **áudios** do Brasil 61 exigem cadastro (não usados).
- **Previsão do Tempo (Brasil 61)**: bloco separado na home com a previsão por região (Sul, Sudeste,
  Centro-Oeste, Norte, Nordeste), do mesmo feed.
- **Previsão local do ouvinte**: chip no **canto superior direito** com o tempo **da cidade do próprio
  ouvinte** — detecta a localização **automaticamente pelo IP (Cloudflare `request.cf`)**, sem pedir
  permissão, e busca temperatura/umidade/vento na **Open-Meteo** (grátis, sem chave). Endpoint
  `/api/weather`, atualiza a cada 15 min.

## 7. Tabelas do banco (D1)
`tracks` (id, kind[music/ad], title, artist, r2key, duration, ord, license, credit, **program**, created_at),
`settings` (k,v — guarda o "state": rádio, autodj, ads, schedule, social, liveProgram, ytcache, **b61cache**, **peak**),
`users` (u,h,role), `sessions` (token,u,expires), `banners` (…, **views**, **clicks**), `events`, `news`,
`presence` (sid,at,playing), `requests` (id,name,**city**,msg,done,created_at — pedidos dos ouvintes).
> A grade (`schedule`) e o pico de ouvintes (`peak`) ficam dentro de `settings` (chaves `state` e `peak`).

## 8. ⚠️ Incidentes e lições
- **16/12/2026 — perda da tabela `tracks`**: durante testes, as 9 músicas sumiram do banco
  (causa não 100% identificada; áudios no R2 continuaram intactos). **Recuperado** com
  **D1 Time Travel** restaurando para `2026-12-16T18:00:00Z`.
  - **D1 Time Travel**: mantém **30 dias** de histórico; `wrangler d1 time-travel info radio-itaitiva`
    e `... restore radio-itaitiva --timestamp=<ISO>` (ou `--bookmark=<id>`).
  - ⚠️ A restauração reverte o **banco INTEIRO** àquele ponto (perde o que mudou depois).
  - Lição: antes de testes pesados, evitar operações que apaguem em massa; o restore salva.
- **Login — nomes dos campos**: o endpoint `POST /api/login` espera o corpo **`{ u, p }`** (não
  `{ user, pass }`). Mandar o nome errado dá **401 "Usuário ou senha incorretos"** mesmo com a senha
  certa. A senha é **SHA-256 simples, sem sal** (`users.h`); dá para conferir offline comparando
  `sha256(senha)` com o hash salvo, sem precisar criar sessão.
- **Semear dados sem login**: dá para editar o `state` direto no D1 (ler `settings` chave `state`,
  mesclar em memória e regravar com `UPDATE`) — foi assim que a **grade inicial** foi inserida
  preservando `social` e as outras chaves (evita a corrida com login/sessão).

## 9. Histórico de versões recentes
- **v21** — Página dedicada por programa (upload de músicas/propagandas próprias).
- **v22** — Ouvintes reais (presença por heartbeat) no lugar do número simulado.
- **v23** — Correção de corrida: ao entrar pela intro com o worker "frio", tocava o som de
  demonstração sintetizado; agora sempre toca a **música real** sincronizada.
- **v24** — Pedidos de música: formulário da home passa a salvar no banco e aba 📨 Pedidos no Admin.
- **v25** — Home enxuta/responsiva: player único no rodapé (play+volume+música), notícias em evidência no topo, 3→1 player.
- **v26** — Banner "destaque" contido (máx 150px, centralizado, rótulo Publicidade) + toast de pedido novo só p/ admin logado.
- **v27** — Open Graph (preview no WhatsApp), PWA (manifest.json, instalável) e Media Session (música+logo na tela de bloqueio).
- **v28** — Métricas de banners/ouvintes no Admin (impressões, cliques, CTR, pico), pedido com
  cidade + atalho WhatsApp, grade entra no ar por horário (Brasília), otimização de imagens no upload,
  capa de compartilhamento `og-cover.png` (summary_large_image) e **grade inicial de 6 blocos** semeada
  (Manhã Itaitiva, Sua Música, Jornal do Meio-Dia, Tarde Itaitiva, Conexão Noite, Madrugada Itaitiva).
- **v29** — Giro de Notícias (3 por vez rodando) + Previsão do Tempo por região, do feed gratuito
  Brasil 61 (`/api/brasil61`, cache 30 min no Worker). Crédito "Fonte: Brasil 61".
- **v30** — Previsão local do ouvinte no canto superior direito: cidade detectada pelo IP
  (Cloudflare geo) + Open-Meteo (temperatura/umidade/vento), endpoint `/api/weather`.
- **v31** — Giro de Notícias por categoria: além de notícias, entram 💰 Economia (dólar), 🎲 Loteria
  e 📡 Brasil Antenado, com selo por card, mais recentes primeiro (até 12 no rodízio).
- **v32** — Botão opcional "📍 usar minha localização exata" ao lado do chip de clima: pede permissão
  do navegador (`navigator.geolocation`), salva lat/lon em `localStorage` (`wxgeo`) e passa para
  `/api/weather?lat=&lon=` — mostra "📍 Minha localização". Clicar de novo volta ao automático (IP).
  Sem permissão/suporte o clima segue pela região detectada no IP, como antes.
- **v33** — Barra de categorias de notícias (`.topnews-nav`) passou de rolagem horizontal
  (`overflow-x:auto`) para quebra em linhas (`flex-wrap:wrap`); no celular os botões esticam.
- **v34–v36** — Bate-papo ao vivo dos ouvintes (💬) com moderação:
  - Tabela D1 `chat (id,name,text,ip,created_at)`; estado `chat:{on:true}` em `settings/state`.
  - Público: `GET /api/chat` (últimas 60, + `on`) e `POST /api/chat` (nome≤24, texto≤240).
    Anti-flood por IP (mín. 3s entre msgs, máx. 10/min) e filtro de palavrões (`maskBad`, mascara com ***).
    Mantém só as 400 mais recentes. Seção `#chatSec` na home, atualiza sozinha a cada 5s.
  - Admin (aba 💬 Bate-papo): `GET /api/chat/admin` (com IP), `DELETE /api/chat/:id`,
    `POST /api/chat/clear`, `POST /api/chat/toggle` (abre/fecha). v35=ajuste layout send-row; v36=botões admin.

## 10. Ideias / pendências abertas
- **Domínio próprio** — adiado até ter receita (hoje o endereço é o `.workers.dev`). Quando for a hora:
  comprar domínio, apontar na Cloudflare e atualizar as URLs do Open Graph.
- **Conteúdo a cadastrar pelo dono**: notícias reais (não são inventadas), **número de WhatsApp** em
  Admin → Redes (enquanto vazio, o botão de WhatsApp do pedido fica oculto), e ajustar nomes/horários
  da grade semeada se quiser. A grade inicial de 6 blocos já está no ar para editar.
- (Opção) Rótulo mostrar **"ouvindo agora"** (só quem está com som tocando) em vez de "conectados".
- Instagram automático (via serviço tipo Behold) — hoje é manual, por escolha.
- Direitos autorais: tarifas ECAD para rádio; fontes grátis liberadas (Pixabay, Biblioteca de
  Áudio do YouTube, etc.). Faixas comerciais ficam marcadas como ECAD no campo de licença.

---
### Como retomar numa conversa nova
1. Abrir a pasta `C:/Users/hotim/radio-itaitiva` e ler este `PROJETO.md`.
2. `git pull origin cloud` para pegar a última versão.
3. Conferir `npx --yes wrangler@4 whoami` (conta Cloudflare) e testar o site no ar.
4. Seguir o fluxo da seção 4 para qualquer mudança.
