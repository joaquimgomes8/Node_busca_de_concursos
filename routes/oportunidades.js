const express = require('express');
const router = express.Router();
const db = require('../database/db');

// Listar oportunidades com filtros
router.get('/', (req, res) => {
  const { cidade, escolaridade, tipo } = req.query;

  let sql = 'SELECT * FROM oportunidades WHERE 1=1';
  const params = [];

  if (cidade) {
    sql += ' AND cidade LIKE ?';
    params.push(`%${cidade}%`);
  }
  if (escolaridade) {
    sql += ' AND escolaridade LIKE ?';
    params.push(`%${escolaridade}%`);
  }
  if (tipo) {
    sql += ' AND tipo LIKE ?';
    params.push(`%${tipo}%`);
  }

  sql += ' ORDER BY criado_em DESC';

  try {
    const rows = db.prepare(sql).all(...params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ erro: err.message });
  }
});

// Buscar por ID
router.get('/:id', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM oportunidades WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ erro: 'Não encontrada' });
    res.json(row);
  } catch (err) {
    res.status(500).json({ erro: err.message });
  }
});

// (Opcional) Rota manual para inserir oportunidade — útil para testes
router.post('/', (req, res) => {
  const {
    titulo, orgao, cidade, vagas, salario,
    escolaridade, prazo, data_abertura,
    link_oficial, tipo, fonte
  } = req.body;

  try {
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO oportunidades
      (titulo, orgao, cidade, vagas, salario, escolaridade, prazo, data_abertura, link_oficial, tipo, fonte)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const result = stmt.run(
      titulo, orgao, cidade, vagas, salario,
      escolaridade, prazo, data_abertura,
      link_oficial, tipo, fonte
    );
    res.json({ id: result.lastInsertRowid, mensagem: 'Oportunidade salva!' });
  } catch (err) {
    res.status(400).json({ erro: err.message });
  }
});

module.exports = router;