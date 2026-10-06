const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const dbPath = process.env.DB_PATH || './database/radar.db';
const db = new DatabaseSync(dbPath);

// Tabela de usuários
db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT,
    cidade TEXT,
    regiao TEXT,
    escolaridade TEXT,
    area TEXT,
    tipo TEXT,
    faixa_salarial TEXT,
    salario_min REAL,
    salario_max REAL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// Tabela de oportunidades
db.exec(`
  CREATE TABLE IF NOT EXISTS oportunidades (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo TEXT NOT NULL,
    orgao TEXT,
    cidade TEXT,
    vagas TEXT,
    salario TEXT,
    escolaridade TEXT,
    prazo TEXT,
    data_abertura TEXT,
    link_oficial TEXT,
    tipo TEXT,
    fonte TEXT,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(link_oficial)
  )
`);

// Tabela de alertas
db.exec(`
  CREATE TABLE IF NOT EXISTS alertas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER,
    oportunidade_id INTEGER,
    enviado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(usuario_id) REFERENCES usuarios(id),
    FOREIGN KEY(oportunidade_id) REFERENCES oportunidades(id)
  )
`);

// --- Migrações (seguras para rodar várias vezes; não apagam dados) ---
function garantirColuna(tabela, coluna, tipo) {
  const colunas = db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name);
  if (!colunas.includes(coluna)) {
    db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
  }
}

// prazo_iso: data no formato AAAA-MM-DD (permite ordenar e filtrar por data)
garantirColuna('oportunidades', 'prazo_iso', 'TEXT');
// municipio: nome do município quando dá para extrair do título
garantirColuna('oportunidades', 'municipio', 'TEXT');
garantirColuna('usuarios', 'password_hash', 'TEXT');
garantirColuna('usuarios', 'salario_min', 'REAL');
garantirColuna('usuarios', 'salario_max', 'REAL');
// alertas por e-mail: o usuário precisa ligar (opt-in) e tem um token próprio para se descadastrar
garantirColuna('usuarios', 'alertas_email', 'INTEGER DEFAULT 0');
garantirColuna('usuarios', 'token_descadastro', 'TEXT');

db.exec(`
  CREATE TABLE IF NOT EXISTS sessoes (
    token_hash TEXT PRIMARY KEY,
    usuario_id INTEGER NOT NULL,
    expira_em DATETIME NOT NULL,
    FOREIGN KEY(usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
  )
`);

// Preenche prazo_iso nos registros antigos (prazo no formato DD/MM/AAAA)
db.exec(`
  UPDATE oportunidades
  SET prazo_iso = substr(prazo, 7, 4) || '-' || substr(prazo, 4, 2) || '-' || substr(prazo, 1, 2)
  WHERE prazo_iso IS NULL
    AND prazo GLOB '[0-9][0-9]/[0-9][0-9]/[0-9][0-9][0-9][0-9]'
`);

db.exec('CREATE INDEX IF NOT EXISTS idx_oportunidades_prazo ON oportunidades(prazo_iso)');
db.exec('CREATE INDEX IF NOT EXISTS idx_oportunidades_estado ON oportunidades(cidade)');
// Um alerta por usuário e concurso (impede e-mails repetidos)
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_alertas_usuario_oportunidade ON alertas(usuario_id, oportunidade_id)');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_token_descadastro ON usuarios(token_descadastro)');

console.log('✅ Banco de dados pronto (SQLite nativo)');

module.exports = db;
