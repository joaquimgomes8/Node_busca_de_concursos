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

  db.all(sql, params, (err, rows) => {
    if (err) return res.status(500).json({ erro: err.message });
    res.json(rows);
  });
});

// Buscar por ID
router.get('/:id', (req, res) => {
  db.get('SELECT * FROM oportunidades WHERE id = ?', [req.params.id], (err, row) => {
    if (err) return res.status(500).json({ erro: err.message });
    if (!row) return res.status(404).json({ erro: 'Não encontrada' });
    res.json(row);
  });
});

module.exports = router;