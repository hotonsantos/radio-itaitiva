-- Rádio Itaitiva — estrutura do banco D1

-- Faixas de áudio (músicas e propagandas)
CREATE TABLE IF NOT EXISTS tracks (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL DEFAULT 'music',   -- 'music' | 'ad'
  title      TEXT NOT NULL,
  artist     TEXT NOT NULL DEFAULT '',
  r2key      TEXT NOT NULL,                    -- chave do arquivo no R2
  duration   REAL NOT NULL DEFAULT 0,          -- segundos
  ord        INTEGER NOT NULL DEFAULT 0,       -- ordem na sequência
  created_at INTEGER NOT NULL
);

-- Configurações gerais (JSON em 'state')
CREATE TABLE IF NOT EXISTS settings (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- Usuários do painel
CREATE TABLE IF NOT EXISTS users (
  u    TEXT PRIMARY KEY,
  h    TEXT NOT NULL,                          -- hash SHA-256 (hex) da senha
  role TEXT NOT NULL DEFAULT 'Administrador'
);

-- Sessões de login
CREATE TABLE IF NOT EXISTS sessions (
  token   TEXT PRIMARY KEY,
  u       TEXT NOT NULL,
  expires INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tracks_kind_ord ON tracks(kind, ord);
