const express = require('express');
const router = express.Router();
const db = require('../database/db');

router.post('/', (req, res) => {
  const { nome, email } = req.body || {};
  const nomeNormalizado = typeof nome === 'string' ? nome.trim() : '';
  const emailNormalizado = typeof email === 'string' ? email.trim().toLowerCase() : '';

  if (!nomeNormalizado || !emailNormalizado) {
    return res.status(400).json({ erro: 'Nome e e-mail são obrigatórios.' });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalizado)) {
    return res.status(400).json({ erro: 'Informe um e-mail válido.' });
  }

  try {
    const existente = db.prepare('SELECT id FROM usuarios WHERE email = ?').get(emailNormalizado);
    if (existente) {
      return res.json({ id: existente.id, mensagem: 'Acesso liberado.' });
    }

    const stmt = db.prepare(
      'INSERT INTO usuarios (nome, email) VALUES (?, ?)'
    );
    const result = stmt.run(nomeNormalizado, emailNormalizado);
    res.json({ id: result.lastInsertRowid, mensagem: 'Usuário cadastrado!' });
  } catch (err) {
    if (err.errcode === 2067) {
      return res.status(409).json({ erro: 'Este e-mail já está cadastrado.' });
    }

    console.error('Erro ao cadastrar usuário:', err.message);
    res.status(500).json({ erro: 'Não foi possível cadastrar o usuário.' });
  }
});

router.get('/', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM usuarios').all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ erro: err.message });
  }
});

router.get('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ erro: 'ID de usuário inválido.' });
  }

  try {
    const usuario = db.prepare(
      'SELECT id, nome FROM usuarios WHERE id = ?'
    ).get(id);
    if (!usuario) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    res.json(usuario);
  } catch (err) {
    console.error('Erro ao buscar usuário:', err.message);
    res.status(500).json({ erro: 'Não foi possível carregar o usuário.' });
  }
});

module.exports = router;