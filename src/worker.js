// ====================================================================
// Rádio Itaitiva — Worker (site estático + API + D1 + R2)
// ====================================================================

const DEFAULT_STATE = {
  radio:   { name:"Rádio Itaitiva", tagline:"Ao vivo • 24h", bitrate:"128 kbps" },
  autodj:  { mode:"sequencial" },
  ads:     { everySongs:3 },
  schedule:[
    { time:"06h", show:"Manhã Cítrica", host:"Bruno Lima", live:false },
    { time:"10h", show:"AutoDJ Itaitiva", host:"Seleção automática", live:true },
    { time:"14h", show:"Tarde Verde", host:"Marina Sol", live:false },
    { time:"18h", show:"Happy Hour FM", host:"DJ Taiti (ao vivo)", live:false },
    { time:"22h", show:"Night Lounge", host:"AutoDJ", live:false },
  ],
  social:  { instagram:"", whatsapp:"", youtube:"" },
  chat:    { on:false },
};

// filtro simples de palavrões (pt-br) — mascara com asteriscos, não bloqueia a mensagem
const BAD_WORDS = ["porra","caralho","buceta","cacete","merda","foder","fodase","foda-se","puta","putaria","puto","viado","viadinho","cuzão","cuzao","arrombado","corno","desgraça","desgraçado","piranha","vagabunda","vagabundo","otário","otario","babaca","escroto","fdp","vsf","pqp","krl","arromba","xoxota","rola","pau no cu","vai se fuder","vai tomar no"];
function maskBad(text){
  let t = text;
  for(const w of BAD_WORDS){
    const re = new RegExp(w.replace(/[.*+?^${}()|[\]\\-]/g,"\\$&"), "gi");
    t = t.replace(re, m => m[0] + "*".repeat(Math.max(1, m.length-1)));
  }
  return t;
}

// ---------- utilitários ----------
const json = (data, status=200, headers={}) =>
  new Response(JSON.stringify(data), { status, headers:{ "content-type":"application/json; charset=utf-8", ...headers } });

async function sha(s){
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
const uid = () => crypto.randomUUID();

// ---------- inicialização do banco (idempotente) ----------
// Obs.: não cacheamos a promise entre requisições — no Cloudflare Workers uma
// promise criada numa requisição não pode resolver em outra (daria erro 500).
let initialized = false;
async function ensureInit(env){
  if(initialized) return;
  await (async ()=>{
    await env.DB.exec("CREATE TABLE IF NOT EXISTS tracks (id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'music', title TEXT NOT NULL, artist TEXT NOT NULL DEFAULT '', r2key TEXT NOT NULL, duration REAL NOT NULL DEFAULT 0, ord INTEGER NOT NULL DEFAULT 0, license TEXT NOT NULL DEFAULT 'cc', credit TEXT NOT NULL DEFAULT '', program TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)");
    // migração: adiciona colunas novas em bancos antigos (ignora se já existem)
    // program = '' significa acervo geral (AutoDJ); senão, pertence a um programa da grade.
    for(const col of ["license TEXT NOT NULL DEFAULT 'cc'", "credit TEXT NOT NULL DEFAULT ''", "program TEXT NOT NULL DEFAULT ''"]){
      try { await env.DB.exec("ALTER TABLE tracks ADD COLUMN "+col); } catch(e){ /* coluna já existe */ }
    }
    await env.DB.exec("CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
    await env.DB.exec("CREATE TABLE IF NOT EXISTS users (u TEXT PRIMARY KEY, h TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'Administrador')");
    await env.DB.exec("CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, u TEXT NOT NULL, expires INTEGER NOT NULL)");
    await env.DB.exec("CREATE TABLE IF NOT EXISTS banners (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', slot TEXT NOT NULL DEFAULT 'destaque', img TEXT NOT NULL, ord INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)");
    await env.DB.exec("CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, title TEXT NOT NULL, whentxt TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '', descr TEXT NOT NULL DEFAULT '', ord INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)");
    await env.DB.exec("CREATE TABLE IF NOT EXISTS news (id TEXT PRIMARY KEY, category TEXT NOT NULL DEFAULT 'mundo', title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', img TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', featured INTEGER NOT NULL DEFAULT 0, author TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)");
    await env.DB.exec("CREATE TABLE IF NOT EXISTS presence (sid TEXT PRIMARY KEY, at INTEGER NOT NULL, playing INTEGER NOT NULL DEFAULT 0)");
    await env.DB.exec("CREATE TABLE IF NOT EXISTS requests (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', msg TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)");
    await env.DB.exec("CREATE TABLE IF NOT EXISTS chat (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', text TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)");
    try { await env.DB.exec("ALTER TABLE news ADD COLUMN author TEXT NOT NULL DEFAULT ''"); } catch(e){ /* coluna já existe */ }
    try { await env.DB.exec("ALTER TABLE requests ADD COLUMN city TEXT NOT NULL DEFAULT ''"); } catch(e){ /* já existe */ }
    try { await env.DB.exec("ALTER TABLE banners ADD COLUMN views INTEGER NOT NULL DEFAULT 0"); } catch(e){ /* já existe */ }
    try { await env.DB.exec("ALTER TABLE banners ADD COLUMN clicks INTEGER NOT NULL DEFAULT 0"); } catch(e){ /* já existe */ }
    // seed admin
    const u = await env.DB.prepare("SELECT COUNT(*) c FROM users").first();
    if(!u || !u.c){
      await env.DB.prepare("INSERT INTO users (u,h,role) VALUES (?,?,?)")
        .bind("admin", await sha("itaitiva2026"), "Administrador").run();
    }
    // seed settings
    const s = await env.DB.prepare("SELECT v FROM settings WHERE k='state'").first();
    if(!s){
      await env.DB.prepare("INSERT INTO settings (k,v) VALUES ('state',?)")
        .bind(JSON.stringify(DEFAULT_STATE)).run();
    }
  })();
  initialized = true;
}

async function getState(env){
  const row = await env.DB.prepare("SELECT v FROM settings WHERE k='state'").first();
  if(!row) return structuredClone(DEFAULT_STATE);
  try { return { ...structuredClone(DEFAULT_STATE), ...JSON.parse(row.v) }; }
  catch { return structuredClone(DEFAULT_STATE); }
}
async function setState(env, state){
  await env.DB.prepare("INSERT INTO settings (k,v) VALUES ('state',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v")
    .bind(JSON.stringify(state)).run();
}

// ---------- autenticação ----------
async function auth(request, env){
  const h = request.headers.get("Authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if(!token) return null;
  const row = await env.DB.prepare("SELECT u,expires FROM sessions WHERE token=?").bind(token).first();
  if(!row || row.expires < Date.now()) return null;
  return row.u;
}
function needAuth(){ return json({ error:"Não autorizado" }, 401); }

// ---------- faixas / timeline ----------
async function listTracks(env, program){
  let r;
  if(program===undefined){
    r = await env.DB.prepare("SELECT id,kind,title,artist,duration,ord,license,credit,program FROM tracks ORDER BY kind, ord, created_at").all();
  } else {
    r = await env.DB.prepare("SELECT id,kind,title,artist,duration,ord,license,credit,program FROM tracks WHERE program=? ORDER BY kind, ord, created_at").bind(program).all();
  }
  const rows = r.results || [];
  return { music: rows.filter(t=>t.kind==="music"), ads: rows.filter(t=>t.kind==="ad") };
}
function interleave(music, ads, every){
  const seq = []; let c = 0;
  for(const m of music){
    seq.push(m); c++;
    if(every>0 && ads.length && c % every === 0){
      seq.push(ads[(Math.floor(c/every)-1) % ads.length]);
    }
  }
  // se o programa só tem propagandas (sem música), toca as propagandas em sequência
  if(!seq.length && ads.length) return ads.slice();
  return seq;
}
async function buildTimeline(env){
  const st = await getState(env);
  const every = Math.max(0, +(st.ads?.everySongs||0));
  // Programa no ar (ativação manual): toca as MÚSICAS E PROPAGANDAS DO PRÓPRIO PROGRAMA, em loop.
  const liveId = st.liveProgram || "";
  if(liveId){
    const prog = (st.schedule||[]).find(s=> s && s.id===liveId);
    const { music, ads } = await listTracks(env, liveId);
    if((music.length || ads.length) && prog){
      return { seq: interleave(music, ads, every), program: prog.show || "" };
    }
  }
  // AutoDJ (padrão): acervo geral (program=''), música com propaganda a cada N.
  const g = await listTracks(env, "");
  return { seq: interleave(g.music, g.ads, every), program: "" };
}
async function nowPlaying(env){
  const { seq, program } = await buildTimeline(env);
  if(!seq.length) return { empty:true };
  const DUR = t => (t.duration && t.duration>0) ? t.duration : 180;
  const total = seq.reduce((s,t)=>s+DUR(t), 0);
  const epoch = Number(env.RADIO_EPOCH||0);
  let pos = (Date.now()/1000 - epoch) % total; if(pos<0) pos += total;
  let acc=0, idx=0, off=0;
  for(let i=0;i<seq.length;i++){ const d=DUR(seq[i]); if(pos < acc+d){ idx=i; off=pos-acc; break; } acc+=d; }
  const cur = seq[idx], next = seq[(idx+1)%seq.length];
  return {
    id:cur.id, title:cur.title, artist:cur.artist, kind:cur.kind,
    duration:DUR(cur), offset:Math.max(0,off), serverTime:Date.now(), program,
    next:{ title:next.title, artist:next.artist, kind:next.kind }
  };
}

// ---------- servir áudio do R2 (com suporte a Range) ----------
async function serveAudio(request, env, key){
  const head = await env.AUDIO.head(key);
  if(!head) return new Response("Áudio não encontrado", { status:404 });
  const size = head.size;
  const range = request.headers.get("Range");
  let status=200, start=0, end=size-1;
  if(range){
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if(m){ start = m[1] ? +m[1] : 0; end = m[2] ? +m[2] : size-1; status=206; }
  }
  const len = end - start + 1;
  const obj = await env.AUDIO.get(key, status===206 ? { range:{ offset:start, length:len } } : undefined);
  const headers = new Headers();
  headers.set("Content-Type", head.httpMetadata?.contentType || "audio/mpeg");
  headers.set("Accept-Ranges", "bytes");
  headers.set("Content-Length", String(len));
  headers.set("Cache-Control", "public, max-age=3600");
  if(status===206) headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  return new Response(obj.body, { status, headers });
}

// ---------- YouTube (feed público RSS do canal) ----------
function decodeXml(s){
  return String(s||"")
    .replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">")
    .replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&apos;/g,"'")
    .replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(+n));
}
// Busca uma URL com resiliência: tenta direto e, se o YouTube bloquear o servidor
// (comum com IPs de datacenter), cai para um proxy público que busca pela infra deles.
async function robustText(target){
  try{
    const r = await fetch(target, {
      headers:{ "user-agent":"Mozilla/5.0 (compatible; RadioFeedBot/1.0)", "accept-language":"pt-BR,pt;q=0.9" },
      cf:{ cacheTtl:1800, cacheEverything:true }
    });
    if(r.ok){ const t = await r.text(); if(t && t.length>80) return t; }
  }catch(e){}
  try{
    const r2 = await fetch("https://api.allorigins.win/raw?url="+encodeURIComponent(target), { cf:{ cacheTtl:1800, cacheEverything:true } });
    if(r2.ok){ const t = await r2.text(); if(t && t.length>80) return t; }
  }catch(e){}
  return "";
}
function parseYtXml(xml, max){
  const out = [];
  for(const e of String(xml||"").split("<entry>").slice(1)){
    const vid = (e.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)||[])[1];
    if(!vid) continue;
    const title = decodeXml((e.match(/<title>([^<]*)<\/title>/)||[])[1]||"Vídeo");
    const published = (e.match(/<published>([^<]+)<\/published>/)||[])[1]||"";
    out.push({ id:vid, title, published, url:"https://www.youtube.com/watch?v="+vid, thumb:"https://i.ytimg.com/vi/"+vid+"/hqdefault.jpg" });
    if(out.length>=max) break;
  }
  return out;
}
// Descobre o channelId (UC...) a partir do que o admin digitou (link, @handle, /c/, /user/ ou o próprio ID).
async function resolveYtChannelId(src){
  const s = (src||"").trim();
  if(!s) return "";
  let m = s.match(/channel\/(UC[0-9A-Za-z_-]{20,})/);
  if(m) return m[1];
  if(/^UC[0-9A-Za-z_-]{20,}$/.test(s)) return s;
  let target;
  if(/^https?:\/\//i.test(s)) target = s;
  else if(s.startsWith("@")) target = "https://www.youtube.com/"+s;
  else target = "https://www.youtube.com/@"+s.replace(/^\/+/,"");
  const html = await robustText(target);
  if(!html) return "";
  const mm = html.match(/"(?:channelId|externalId)":"(UC[0-9A-Za-z_-]{20,})"/)
          || html.match(/channel\/(UC[0-9A-Za-z_-]{20,})/);
  return mm ? mm[1] : "";
}
// Lê o RSS do canal (com proxy de reserva) e devolve os vídeos mais recentes.
async function fetchYtVideos(channelId, max=3){
  const feed = "https://www.youtube.com/feeds/videos.xml?channel_id="+channelId;
  let out = parseYtXml(await robustText(feed), max);
  if(out.length) return out;
  // último recurso: conversor RSS→JSON
  try{
    const r = await fetch("https://api.rss2json.com/v1/api.json?rss_url="+encodeURIComponent(feed), { cf:{ cacheTtl:1800, cacheEverything:true } });
    if(r.ok){
      const d = await r.json();
      if(d && d.status==="ok" && Array.isArray(d.items)){
        for(const it of d.items.slice(0,max)){
          const vid = ((it.link||"").match(/[?&]v=([\w-]{6,})/)||[])[1] || ((it.guid||"").match(/([\w-]{11})$/)||[])[1] || "";
          out.push({
            id:vid, title:it.title||"Vídeo", published:it.pubDate||"",
            url:it.link||("https://www.youtube.com/watch?v="+vid),
            thumb: vid ? "https://i.ytimg.com/vi/"+vid+"/hqdefault.jpg" : (it.thumbnail||"")
          });
        }
      }
    }
  }catch(e){}
  return out;
}

// ---------- Brasil 61 (feed de notícias gratuito, livre reprodução) ----------
function b61Field(block, tag){
  const m = block.match(new RegExp("<"+tag+">([\\s\\S]*?)<\\/"+tag+">"));
  if(!m) return "";
  let v = m[1].trim();
  const cd = v.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/); if(cd) v = cd[1].trim();
  return decodeXml(v).trim();
}
function b61Classify(title){
  const t = (title||"").toLowerCase();
  if(t.startsWith("previsão do tempo") || t.startsWith("previsao do tempo")) return { kind:"tempo" };
  if(/(loteria|lotof[aá]cil|mega-?sena|quina|resultado da lot|timemania|dupla sena|dia de sorte|milion[aá]ria|federal \d)/.test(t))
    return { kind:"news", cat:"Loteria", icon:"🎲" };
  if(/(d[óo]lar|c[âa]mbio|euro|boi gordo|arroba|saca de|soja|milho|caf[ée]|cepea|ibovespa|a[çc][õo]es|infla[çc][ãa]o|juros|selic)/.test(t))
    return { kind:"news", cat:"Economia", icon:"💰" };
  if(t.includes("brasil antenado") || t.includes("parab[óo]lica") || /kit.*(tv digital|antena)/.test(t))
    return { kind:"news", cat:"Brasil Antenado", icon:"📡" };
  return { kind:"news", cat:"Notícias", icon:"📰" };
}
async function fetchBrasil61(){
  const xml = await robustText("https://brasil61.com/rss");
  if(!xml) return null;
  const news = [], weather = [];
  for(const raw of String(xml).split("<item>").slice(1)){
    const block = raw.split("</item>")[0];
    const title = b61Field(block, "title");
    if(!title) continue;
    const link = b61Field(block, "link");
    const date = b61Field(block, "pubDate");
    let img = (block.match(/<media:thumbnail[^>]*url="([^"]+)"/)||[])[1]
           || (block.match(/<media:content[^>]*url="([^"]+)"/)||[])[1]
           || (block.match(/<img[^>]+src="([^"]+)"/)||[])[1] || "";
    const cl = b61Classify(title);
    if(cl.kind==="tempo"){
      if(weather.length<6){
        const reg = (title.match(/(Centro-Oeste|Sudeste|Nordeste|Norte|Sul)/)||[])[1] || "";
        weather.push({ title, link, date, region:reg });
      }
    } else {
      // tudo que não é previsão do tempo entra no Giro (mais recentes primeiro), com categoria
      if(news.length<12) news.push({ title, link, date, img, cat:cl.cat, icon:cl.icon });
    }
    if(news.length>=12 && weather.length>=6) break;
  }
  return { news, weather };
}

// ---------- Previsão do tempo (Open-Meteo, grátis e sem chave) ----------
function wmo(code){
  const c = Number(code);
  if(c===0) return { icon:"☀️", desc:"Céu limpo" };
  if(c===1||c===2) return { icon:"⛅", desc:"Parcialmente nublado" };
  if(c===3) return { icon:"☁️", desc:"Nublado" };
  if(c===45||c===48) return { icon:"🌫️", desc:"Névoa" };
  if(c>=51&&c<=57) return { icon:"🌦️", desc:"Garoa" };
  if(c>=61&&c<=65) return { icon:"🌧️", desc:"Chuva" };
  if(c===66||c===67) return { icon:"🌧️", desc:"Chuva congelante" };
  if(c>=71&&c<=77) return { icon:"❄️", desc:"Neve" };
  if(c>=80&&c<=82) return { icon:"🌦️", desc:"Pancadas de chuva" };
  if(c===85||c===86) return { icon:"🌨️", desc:"Pancadas de neve" };
  if(c===95) return { icon:"⛈️", desc:"Tempestade" };
  if(c===96||c===99) return { icon:"⛈️", desc:"Tempestade com granizo" };
  return { icon:"🌡️", desc:"Tempo agora" };
}

// ---------- API ----------
async function api(request, env, url){
  await ensureInit(env);
  const p = url.pathname;
  const method = request.method;

  // ---- públicos ----
  if(p==="/api/state" && method==="GET"){
    const st = await getState(env);
    const tracks = await listTracks(env);
    const banners = (await env.DB.prepare("SELECT id,title,link,slot,ord FROM banners WHERE active=1 ORDER BY slot, ord, created_at").all()).results || [];
    const events  = (await env.DB.prepare("SELECT id,title,whentxt,place,descr,ord FROM events ORDER BY ord, created_at").all()).results || [];
    const news    = (await env.DB.prepare("SELECT id,category,title,summary,body,img,link,featured,author,created_at FROM news ORDER BY created_at DESC LIMIT 60").all()).results || [];
    return json({ ...st, tracks, banners, events, news, cloud:true });
  }
  if(p==="/api/nowplaying" && method==="GET"){
    return json(await nowPlaying(env));
  }
  if(p==="/api/ping" && method==="GET"){
    // presença real: cada aba aberta manda um heartbeat; conta quem está ativo agora
    const now = Date.now();
    const sid = ((url.searchParams.get("sid")||"").slice(0,40)) || uid();
    const playing = url.searchParams.get("playing")==="1" ? 1 : 0;
    const leaving = url.searchParams.get("leave")==="1";
    try{
      if(leaving){
        await env.DB.prepare("DELETE FROM presence WHERE sid=?").bind(sid).run();
      } else {
        await env.DB.prepare("INSERT INTO presence (sid,at,playing) VALUES (?,?,?) ON CONFLICT(sid) DO UPDATE SET at=excluded.at, playing=excluded.playing").bind(sid, now, playing).run();
        if(Math.random() < 0.15){ await env.DB.prepare("DELETE FROM presence WHERE at < ?").bind(now - 120000).run(); }
      }
    }catch(e){}
    let online=0, playingN=0;
    try{
      const row = await env.DB.prepare("SELECT COUNT(*) n, COALESCE(SUM(playing),0) np FROM presence WHERE at > ?").bind(now - 45000).first();
      if(row){ online=row.n||0; playingN=row.np||0; }
    }catch(e){}
    // registra o pico de ouvintes (grava só quando supera o recorde)
    try{ if(online>0){
      const pr = await env.DB.prepare("SELECT v FROM settings WHERE k='peak'").first();
      const peak = pr ? (parseInt(pr.v)||0) : 0;
      if(online>peak) await env.DB.prepare("INSERT INTO settings (k,v) VALUES ('peak',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(online)).run();
    } }catch(e){}
    return json({ online, playing: playingN });
  }
  if(p==="/api/banner-view" && method==="POST"){
    const b=await request.json().catch(()=>({})); if(b.id) try{ await env.DB.prepare("UPDATE banners SET views=views+1 WHERE id=?").bind(b.id).run(); }catch(e){}
    return json({ ok:true });
  }
  if(p==="/api/banner-click" && method==="POST"){
    const b=await request.json().catch(()=>({})); if(b.id) try{ await env.DB.prepare("UPDATE banners SET clicks=clicks+1 WHERE id=?").bind(b.id).run(); }catch(e){}
    return json({ ok:true });
  }
  if(p==="/api/request" && method==="POST"){
    // pedido de música / alô do ouvinte (público)
    const b = await request.json().catch(()=>({}));
    const name = (b.name||"").toString().trim().slice(0,40);
    const city = (b.city||"").toString().trim().slice(0,60);
    const msg  = (b.msg||"").toString().trim().slice(0,160);
    if(!msg) return json({ error:"Escreva o pedido" }, 400);
    // trava simples anti-flood: no máximo ~300 pedidos pendentes guardados
    try{
      const c = await env.DB.prepare("SELECT COUNT(*) n FROM requests WHERE done=0").first();
      if(c && c.n > 300) return json({ ok:true }); // descarta silenciosamente se estourar
    }catch(e){}
    await env.DB.prepare("INSERT INTO requests (id,name,city,msg,done,created_at) VALUES (?,?,?,?,0,?)")
      .bind(uid(), name, city, msg, Date.now()).run();
    return json({ ok:true });
  }
  if(p==="/api/chat" && method==="GET"){
    // bate-papo público: últimas mensagens em ordem cronológica
    const st = await getState(env);
    const on = !(st.chat && st.chat.on===false);
    let rows=[];
    try{ rows = (await env.DB.prepare("SELECT id,name,text,created_at FROM chat ORDER BY created_at DESC LIMIT 60").all()).results || []; }catch(e){}
    rows.reverse();
    return json({ on, messages: rows });
  }
  if(p==="/api/chat" && method==="POST"){
    const st = await getState(env);
    if(st.chat && st.chat.on===false) return json({ error:"O bate-papo está fechado no momento." }, 403);
    const b = await request.json().catch(()=>({}));
    let name = (b.name||"").toString().trim().replace(/\s+/g," ").slice(0,24);
    let text = (b.text||"").toString().trim().replace(/\s+/g," ").slice(0,240);
    if(!text) return json({ error:"Escreva uma mensagem." }, 400);
    if(!name) name = "Ouvinte";
    const ip = (request.headers.get("CF-Connecting-IP")||"0").slice(0,64);
    const now = Date.now();
    // anti-flood por IP: no mínimo 3s entre mensagens e no máx. 10 por minuto
    try{
      const last = await env.DB.prepare("SELECT created_at FROM chat WHERE ip=? ORDER BY created_at DESC LIMIT 1").bind(ip).first();
      if(last && (now - last.created_at) < 3000) return json({ error:"Calma! Espere alguns segundos antes de mandar outra." }, 429);
      const cnt = await env.DB.prepare("SELECT COUNT(*) n FROM chat WHERE ip=? AND created_at > ?").bind(ip, now-60000).first();
      if(cnt && cnt.n >= 10) return json({ error:"Você mandou muitas mensagens seguidas. Aguarde um minuto." }, 429);
    }catch(e){}
    name = maskBad(name); text = maskBad(text);
    await env.DB.prepare("INSERT INTO chat (id,name,text,ip,created_at) VALUES (?,?,?,?,?)")
      .bind(uid(), name, text, ip, now).run();
    // mantém a tabela enxuta: apaga o que passar das 400 mais recentes (de vez em quando)
    try{ if(Math.random() < 0.1){
      await env.DB.prepare("DELETE FROM chat WHERE id NOT IN (SELECT id FROM chat ORDER BY created_at DESC LIMIT 400)").run();
    } }catch(e){}
    return json({ ok:true });
  }
  if(p==="/api/youtube" && method==="GET"){
    const st = await getState(env);
    const srcRaw = (st.social && st.social.youtube) ? st.social.youtube : "";
    const src = srcRaw.trim();
    if(!src || src==="#") return json({ videos:[] });
    const c = st.ytcache || {};
    const sameSrc = c.src===src;
    // vídeos em cache ainda recentes (30 min) → responde na hora
    if(sameSrc && Array.isArray(c.videos) && c.videos.length && (Date.now()-(c.at||0)) < 30*60*1000){
      return json({ videos:c.videos, channelId:c.id||"", cached:true });
    }
    // reaproveita o channelId já resolvido pra não raspar a página do canal toda vez
    const id = (sameSrc && c.id) ? c.id : await resolveYtChannelId(src);
    let videos = id ? await fetchYtVideos(id, 3) : [];
    // se a busca falhar (YouTube às vezes bloqueia servidores), mantém os últimos vídeos bons
    if(!videos.length && sameSrc && Array.isArray(c.videos) && c.videos.length) videos = c.videos;
    // só regrava o cache quando há algo útil (nunca sobrescreve vídeos bons com vazio)
    try{
      if(id || videos.length){
        await setState(env, { ...st, ytcache:{ src, id:id||c.id||"", videos, at: videos.length ? Date.now() : (c.at||0) } });
      }
    }catch(e){}
    return json({ videos, channelId:id||c.id||"" });
  }
  if(p==="/api/brasil61" && method==="GET"){
    const st = await getState(env);
    const c = st.b61cache || {};
    const forceFresh = url.searchParams.get("fresh")==="1";
    // cache de 30 min → responde na hora (a menos que peça ?fresh=1)
    if(!forceFresh && c.at && (Date.now()-c.at) < 30*60*1000 && (Array.isArray(c.news) || Array.isArray(c.weather))){
      return json({ news:c.news||[], weather:c.weather||[], cached:true });
    }
    const fresh = await fetchBrasil61();
    // se falhar a busca, mantém o último cache bom (nunca sobrescreve com vazio)
    if(!fresh || (!fresh.news.length && !fresh.weather.length)){
      return json({ news:c.news||[], weather:c.weather||[], cached:true });
    }
    try{ await setState(env, { ...st, b61cache:{ news:fresh.news, weather:fresh.weather, at:Date.now() } }); }catch(e){}
    return json({ news:fresh.news, weather:fresh.weather });
  }
  if(p==="/api/weather" && method==="GET"){
    const cf = request.cf || {};
    const qs = url.searchParams;
    const lat = qs.get("lat") || cf.latitude;
    const lon = qs.get("lon") || cf.longitude;
    const city = qs.get("city") || cf.city || cf.region || "";
    const region = cf.region || "";
    if(lat===undefined || lat===null || lat==="" || lon===undefined || lon===null || lon==="") return json({ ok:false });
    try{
      const wu = "https://api.open-meteo.com/v1/forecast?latitude="+encodeURIComponent(lat)+"&longitude="+encodeURIComponent(lon)
        + "&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto";
      const r = await fetch(wu, { cf:{ cacheTtl:900, cacheEverything:true } });
      if(!r.ok) return json({ ok:false });
      const d = await r.json();
      const cur = d.current || {};
      if(cur.temperature_2m===undefined) return json({ ok:false });
      const w = wmo(cur.weather_code);
      return json({ ok:true, city, region,
        temp: Math.round(cur.temperature_2m),
        humidity: Math.round(cur.relative_humidity_2m),
        wind: Math.round(cur.wind_speed_10m),
        code: cur.weather_code, icon:w.icon, desc:w.desc });
    }catch(e){ return json({ ok:false }); }
  }
  if(p==="/api/login" && method==="POST"){
    const { u, p:pass } = await request.json().catch(()=>({}));
    const user = await env.DB.prepare("SELECT u,h,role FROM users WHERE lower(u)=lower(?)").bind(u||"").first();
    if(!user || user.h !== await sha(pass||"")) return json({ error:"Usuário ou senha incorretos" }, 401);
    const token = uid(); const expires = Date.now() + 7*24*3600*1000;
    await env.DB.prepare("INSERT INTO sessions (token,u,expires) VALUES (?,?,?)").bind(token, user.u, expires).run();
    return json({ token, user:user.u, role:user.role });
  }

  // ---- protegidos ----
  const me = await auth(request, env);
  if(p==="/api/logout" && method==="POST"){
    const h=request.headers.get("Authorization")||""; const t=h.startsWith("Bearer ")?h.slice(7):"";
    if(t) await env.DB.prepare("DELETE FROM sessions WHERE token=?").bind(t).run();
    return json({ ok:true });
  }
  if(!me) return needAuth();

  if(p==="/api/upload" && method==="POST"){
    const form = await request.formData();
    const file = form.get("file");
    if(!file || typeof file==="string") return json({ error:"Arquivo ausente" }, 400);
    const kind = (form.get("kind")==="ad") ? "ad" : "music";
    const title = (form.get("title")||file.name||"Sem título").toString().slice(0,120);
    const artist = (form.get("artist")||"").toString().slice(0,120);
    const duration = Math.max(0, +(form.get("duration")||0));
    const LIC = ["propria","cc","dominio","ecad"];
    const license = LIC.includes((form.get("license")||"").toString()) ? form.get("license").toString() : "cc";
    const credit = (form.get("credit")||"").toString().slice(0,300);
    const program = (form.get("program")||"").toString().slice(0,60); // '' = acervo geral (AutoDJ)
    const id = uid(); const r2key = `audio/${id}`;
    await env.AUDIO.put(r2key, await file.arrayBuffer(), { httpMetadata:{ contentType:file.type||"audio/mpeg" } });
    const mx = await env.DB.prepare("SELECT COALESCE(MAX(ord),0) m FROM tracks WHERE kind=? AND program=?").bind(kind, program).first();
    await env.DB.prepare("INSERT INTO tracks (id,kind,title,artist,r2key,duration,ord,license,credit,program,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, kind, title, artist, r2key, duration, (mx?.m||0)+1, license, credit, program, Date.now()).run();
    return json({ id, kind, title, artist, duration, license, credit, program });
  }
  if(p==="/api/track-meta" && method==="POST"){
    const { id, license, credit } = await request.json().catch(()=>({}));
    if(!id) return json({ error:"id ausente" }, 400);
    const LIC = ["propria","cc","dominio","ecad"];
    const lic = LIC.includes(license) ? license : "cc";
    await env.DB.prepare("UPDATE tracks SET license=?, credit=? WHERE id=?")
      .bind(lic, (credit||"").toString().slice(0,300), id).run();
    return json({ ok:true });
  }
  if(p.startsWith("/api/track/") && method==="DELETE"){
    const id = p.slice("/api/track/".length);
    const row = await env.DB.prepare("SELECT r2key FROM tracks WHERE id=?").bind(id).first();
    if(row){ await env.AUDIO.delete(row.r2key); await env.DB.prepare("DELETE FROM tracks WHERE id=?").bind(id).run(); }
    return json({ ok:true });
  }
  if(p==="/api/reorder" && method==="POST"){
    const { ids } = await request.json().catch(()=>({ ids:[] }));
    const stmt = env.DB.prepare("UPDATE tracks SET ord=? WHERE id=?");
    await env.DB.batch((ids||[]).map((id,i)=>stmt.bind(i+1, id)));
    return json({ ok:true });
  }
  if(p==="/api/settings" && method==="POST"){
    const body = await request.json().catch(()=>({}));
    const cur = await getState(env);
    await setState(env, { ...cur, ...body });
    return json({ ok:true });
  }
  // --- usuários ---
  if(p==="/api/users" && method==="GET"){
    const r = await env.DB.prepare("SELECT u,role FROM users ORDER BY u").all();
    return json({ users:r.results||[] });
  }
  if(p==="/api/users" && method==="POST"){
    const { u, p:pass, role } = await request.json().catch(()=>({}));
    if(!u || !pass) return json({ error:"Informe usuário e senha" }, 400);
    const ex = await env.DB.prepare("SELECT u FROM users WHERE lower(u)=lower(?)").bind(u).first();
    if(ex) return json({ error:"Usuário já existe" }, 409);
    await env.DB.prepare("INSERT INTO users (u,h,role) VALUES (?,?,?)").bind(u, await sha(pass), role||"Administrador").run();
    return json({ ok:true });
  }
  if(p.startsWith("/api/users/") && method==="DELETE"){
    const u = decodeURIComponent(p.slice("/api/users/".length));
    if(u.toLowerCase()==="admin") return json({ error:"O usuário admin é a conta dona e não pode ser removido." }, 403);
    const c = await env.DB.prepare("SELECT COUNT(*) c FROM users").first();
    if((c?.c||0) <= 1) return json({ error:"Não é possível remover o último usuário" }, 400);
    await env.DB.prepare("DELETE FROM users WHERE u=?").bind(u).run();
    return json({ ok:true });
  }
  if(p==="/api/users/update" && method==="POST"){
    const caller = await env.DB.prepare("SELECT role FROM users WHERE u=?").bind(me).first();
    if((caller?.role||"") !== "Administrador") return json({ error:"Apenas administradores podem editar usuários." }, 403);
    const { u, role, password } = await request.json().catch(()=>({}));
    if(!u) return json({ error:"Usuário não informado" }, 400);
    const target = await env.DB.prepare("SELECT u FROM users WHERE lower(u)=lower(?)").bind(u).first();
    if(!target) return json({ error:"Usuário não encontrado" }, 404);
    const isOwner = target.u.toLowerCase()==="admin";
    if(isOwner && me.toLowerCase()!=="admin") return json({ error:"Só o próprio admin pode alterar a conta dona." }, 403);
    // função
    if(role!==undefined){
      const r = isOwner ? "Administrador" : (["Administrador","Editor"].includes(role) ? role : "Editor");
      await env.DB.prepare("UPDATE users SET role=? WHERE u=?").bind(r, target.u).run();
    }
    // senha
    if(password!==undefined && password!==""){
      if(String(password).length < 4) return json({ error:"A nova senha precisa de ao menos 4 caracteres" }, 400);
      await env.DB.prepare("UPDATE users SET h=? WHERE u=?").bind(await sha(password), target.u).run();
    }
    return json({ ok:true });
  }
  if(p==="/api/password" && method==="POST"){
    const { current, next } = await request.json().catch(()=>({}));
    const user = await env.DB.prepare("SELECT h FROM users WHERE u=?").bind(me).first();
    if(!user || user.h !== await sha(current||"")) return json({ error:"Senha atual incorreta" }, 400);
    if((next||"").length < 4) return json({ error:"A nova senha precisa de ao menos 4 caracteres" }, 400);
    await env.DB.prepare("UPDATE users SET h=? WHERE u=?").bind(await sha(next), me).run();
    return json({ ok:true });
  }

  // --- banners (propaganda de clientes com imagem) ---
  if(p==="/api/banner" && method==="POST"){
    const form = await request.formData();
    const file = form.get("file");
    if(!file || typeof file==="string") return json({ error:"Imagem ausente" }, 400);
    const id = uid(); const r2key = `img/${id}`;
    await env.AUDIO.put(r2key, await file.arrayBuffer(), { httpMetadata:{ contentType:file.type||"image/jpeg" } });
    const SL = ["destaque","patrocinador","instagram"];
    const slot = SL.includes((form.get("slot")||"").toString()) ? form.get("slot").toString() : "destaque";
    const mx = await env.DB.prepare("SELECT COALESCE(MAX(ord),0) m FROM banners WHERE slot=?").bind(slot).first();
    await env.DB.prepare("INSERT INTO banners (id,title,link,slot,img,ord,active,created_at) VALUES (?,?,?,?,?,?,1,?)")
      .bind(id, (form.get("title")||"").toString().slice(0,120), (form.get("link")||"").toString().slice(0,300), slot, r2key, (mx?.m||0)+1, Date.now()).run();
    return json({ id, slot });
  }
  if(p.startsWith("/api/banner/") && method==="DELETE"){
    const id = p.slice("/api/banner/".length);
    const row = await env.DB.prepare("SELECT img FROM banners WHERE id=?").bind(id).first();
    if(row){ await env.AUDIO.delete(row.img); await env.DB.prepare("DELETE FROM banners WHERE id=?").bind(id).run(); }
    return json({ ok:true });
  }
  // --- eventos ---
  if(p==="/api/event" && method==="POST"){
    const b = await request.json().catch(()=>({}));
    if(!b.title) return json({ error:"Informe o título do evento" }, 400);
    const mx = await env.DB.prepare("SELECT COALESCE(MAX(ord),0) m FROM events").first();
    await env.DB.prepare("INSERT INTO events (id,title,whentxt,place,descr,ord,created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(uid(), b.title.slice(0,140), (b.whentxt||"").slice(0,80), (b.place||"").slice(0,120), (b.descr||"").slice(0,400), (mx?.m||0)+1, Date.now()).run();
    return json({ ok:true });
  }
  if(p.startsWith("/api/event/") && method==="DELETE"){
    await env.DB.prepare("DELETE FROM events WHERE id=?").bind(p.slice("/api/event/".length)).run();
    return json({ ok:true });
  }
  if(p==="/api/requests" && method==="GET"){
    const rows = (await env.DB.prepare("SELECT id,name,city,msg,done,created_at FROM requests ORDER BY done ASC, created_at DESC LIMIT 300").all()).results || [];
    const pend = await env.DB.prepare("SELECT COUNT(*) n FROM requests WHERE done=0").first();
    return json({ requests: rows, pending: (pend?pend.n:0) });
  }
  if(p==="/api/stats" && method==="GET"){
    const banners=(await env.DB.prepare("SELECT id,title,slot,views,clicks FROM banners ORDER BY slot, ord, created_at").all()).results||[];
    const pr=await env.DB.prepare("SELECT v FROM settings WHERE k='peak'").first();
    const on=await env.DB.prepare("SELECT COUNT(*) n FROM presence WHERE at > ?").bind(Date.now()-45000).first();
    return json({ banners, peak: pr?(parseInt(pr.v)||0):0, online: on?on.n:0 });
  }
  if(p==="/api/request/done" && method==="POST"){
    const b = await request.json().catch(()=>({}));
    const v = b.done ? 1 : 0;
    await env.DB.prepare("UPDATE requests SET done=? WHERE id=?").bind(v, (b.id||"")).run();
    return json({ ok:true });
  }
  if(p==="/api/requests/clear-done" && method==="POST"){
    await env.DB.prepare("DELETE FROM requests WHERE done=1").run();
    return json({ ok:true });
  }
  if(p.startsWith("/api/request/") && method==="DELETE"){
    await env.DB.prepare("DELETE FROM requests WHERE id=?").bind(p.slice("/api/request/".length)).run();
    return json({ ok:true });
  }
  // --- bate-papo (moderação) ---
  if(p==="/api/chat/admin" && method==="GET"){
    const st = await getState(env);
    const on = !(st.chat && st.chat.on===false);
    const rows = (await env.DB.prepare("SELECT id,name,text,ip,created_at FROM chat ORDER BY created_at DESC LIMIT 200").all()).results || [];
    return json({ on, messages: rows });
  }
  if(p==="/api/chat/toggle" && method==="POST"){
    const b = await request.json().catch(()=>({}));
    const st = await getState(env);
    await setState(env, { ...st, chat: { ...(st.chat||{}), on: !!b.on } });
    return json({ ok:true, on: !!b.on });
  }
  if(p==="/api/chat/clear" && method==="POST"){
    await env.DB.prepare("DELETE FROM chat").run();
    return json({ ok:true });
  }
  if(p.startsWith("/api/chat/") && method==="DELETE"){
    await env.DB.prepare("DELETE FROM chat WHERE id=?").bind(p.slice("/api/chat/".length)).run();
    return json({ ok:true });
  }
  // --- notícias ---
  if(p==="/api/news" && method==="POST"){
    const form = await request.formData();
    const title = (form.get("title")||"").toString().trim().slice(0,200);
    if(!title) return json({ error:"Informe o título da notícia" }, 400);
    const CATS = ["policial","anhanguera","esporte","politica","goias","economia","saude","mundo"];
    const category = CATS.includes((form.get("category")||"").toString()) ? form.get("category").toString() : "mundo";
    const summary = (form.get("summary")||"").toString().slice(0,400);
    const body = (form.get("body")||"").toString().slice(0,8000);
    const link = (form.get("link")||"").toString().slice(0,400);
    const featured = form.get("featured")==="1" ? 1 : 0;
    const id = uid(); let imgkey = "";
    const file = form.get("file");
    if(file && typeof file!=="string"){
      imgkey = `img/news-${id}`;
      await env.AUDIO.put(imgkey, await file.arrayBuffer(), { httpMetadata:{ contentType:file.type||"image/jpeg" } });
    }
    await env.DB.prepare("INSERT INTO news (id,category,title,summary,body,img,link,featured,author,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .bind(id, category, title, summary, body, imgkey, link, featured, me, Date.now()).run();
    return json({ ok:true, id });
  }
  if(p==="/api/news-update" && method==="POST"){
    const form = await request.formData();
    const id = (form.get("id")||"").toString();
    if(!id) return json({ error:"id ausente" }, 400);
    const row = await env.DB.prepare("SELECT img FROM news WHERE id=?").bind(id).first();
    if(!row) return json({ error:"Notícia não encontrada" }, 404);
    const title = (form.get("title")||"").toString().trim().slice(0,200);
    if(!title) return json({ error:"Informe o título da notícia" }, 400);
    const CATS = ["policial","anhanguera","esporte","politica","goias","economia","saude","mundo"];
    const category = CATS.includes((form.get("category")||"").toString()) ? form.get("category").toString() : "mundo";
    const summary = (form.get("summary")||"").toString().slice(0,400);
    const body = (form.get("body")||"").toString().slice(0,8000);
    const link = (form.get("link")||"").toString().slice(0,400);
    const featured = form.get("featured")==="1" ? 1 : 0;
    let imgkey = row.img;
    const file = form.get("file");
    if(file && typeof file!=="string"){
      imgkey = `img/news-${id}`;
      await env.AUDIO.put(imgkey, await file.arrayBuffer(), { httpMetadata:{ contentType:file.type||"image/jpeg" } });
    } else if(form.get("removeImg")==="1"){
      if(row.img) await env.AUDIO.delete(row.img); imgkey = "";
    }
    await env.DB.prepare("UPDATE news SET category=?, title=?, summary=?, body=?, link=?, featured=?, img=? WHERE id=?")
      .bind(category, title, summary, body, link, featured, imgkey, id).run();
    return json({ ok:true, id });
  }
  if(p.startsWith("/api/news/") && method==="DELETE"){
    const id = p.slice("/api/news/".length);
    const row = await env.DB.prepare("SELECT img FROM news WHERE id=?").bind(id).first();
    if(row){ if(row.img) await env.AUDIO.delete(row.img); await env.DB.prepare("DELETE FROM news WHERE id=?").bind(id).run(); }
    return json({ ok:true });
  }

  return json({ error:"Rota não encontrada" }, 404);
}

export default {
  async fetch(request, env, ctx){
    const url = new URL(request.url);
    const p = url.pathname;
    try{
      if(p.startsWith("/api/"))   return await api(request, env, url);
      if(p.startsWith("/audio/") || p.startsWith("/img/")) { await ensureInit(env); return await serveAudio(request, env, p.slice(1)); }
      return env.ASSETS.fetch(request);
    }catch(e){
      return json({ error: e && e.message ? e.message : String(e) }, 500);
    }
  }
};
