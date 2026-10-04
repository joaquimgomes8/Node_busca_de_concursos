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
    cidade TEXT,
    regiao TEXT,
    escolaridade TEXT,
    area TEXT,
    tipo TEXT,
    faixa_salarial TEXT,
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

console.log('✅ Banco de dados pronto (SQLite nativo)');

module.exports = db;