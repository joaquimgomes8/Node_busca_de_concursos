const express = require('express');
const router = express.Router();
const db = require('../database/db');

function normalizar(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function salarioNumerico(salario) {
  const valor = String(salario || '').replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : null;
}

function dentroDaFaixa(salario, faixa) {
  const limites = String(faixa || '').match(/\d+(?:[.,]\d+)?/g);
  if (!limites || limites.length === 0) return true;

  const valor = salarioNumerico(salario);
  if (valor === null) return false;

  const numeros = limites.map((limite) => Number(limite.replace(',', '.')));
  if (numeros.some((numero) => !Number.isFinite(numero))) return false;

  const minimo = Math.min(...numeros);
  const maximo = numeros.length > 1 ? Math.max(...numeros) : Infinity;
  return valor >= minimo && valor <= maximo;
}

function salarioMinimo(salario) {
  return salarioNumerico(salario);
}

function filtrarPorPesquisa(oportunidades, filtros) {
  const cidade = normalizar(filtros.cidade);
  const estado = String(filtros.estado || '').trim().toUpperCase();
  const tema = String(filtros.tema || '').trim();
  const termosTema = tema.split(/[,;|]/).map(normalizar).filter(Boolean);
  const tipo = normalizar(filtros.tipo);
  const escolaridade = normalizar(filtros.escolaridade);
  const minimo = filtros.salarioMin ? Number(filtros.salarioMin) : null;
  const maximo = filtros.salarioMax ? Number(filtros.salarioMax) : null;

  return oportunidades.filter((oportunidade) => {
    const titulo = normalizar(oportunidade.titulo);
    const localidade = normalizar(oportunidade.cidade);

    if (cidade && !titulo.includes(cidade) && !localidade.includes(cidade)) return false;
    if (estado && localidade !== normalizar(estado) &&
        !new RegExp(`(?:^|[^A-Z])${estado}(?=$|[^A-Z])`, 'i').test(oportunidade.titulo || '')) return false;
    if (termosTema.length && !termosTema.some((termo) => titulo.includes(termo))) return false;
    if (tipo && !normalizar(oportunidade.tipo).includes(tipo)) return false;
    if (escolaridade && !normalizar(oportunidade.escolaridade).includes(escolaridade)) return false;

    if (minimo !== null || maximo !== null) {
      const salario = salarioMinimo(oportunidade.salario);
      if (salario === null || (minimo !== null && salario < minimo) ||
          (maximo !== null && salario > maximo)) return false;
    }

    return true;
  });
}

function filtrarPorUsuario(oportunidades, usuario) {
  const tipo = {
    concurso: 'concurso',
    trilhas: 'trilhas de futuro',
    curso: 'curso gratuito',
    bolsa: 'bolsa/capacitacao'
  }[normalizar(usuario.tipo)];

  return oportunidades.filter((oportunidade) => {
    if (tipo && !normalizar(oportunidade.tipo).includes(tipo)) return false;

    const escolaridade = normalizar(usuario.escolaridade);
    if (escolaridade && !normalizar(oportunidade.escolaridade).includes(escolaridade)) return false;

    const area = String(usuario.area || '').trim();
    if (area) {
      const termos = area.split(/[,;|]/).map(normalizar).filter(Boolean);
      const texto = normalizar(oportunidade.titulo);
      if (termos.length && !termos.some((termo) => texto.includes(termo))) return false;
    }

    if (!dentroDaFaixa(oportunidade.salario, usuario.faixa_salarial)) return false;

    const cidade = normalizar(usuario.cidade);
    if (cidade && cidade !== 'mg') {
      const texto = normalizar(`${oportunidade.cidade} ${oportunidade.titulo}`);
      if (!texto.includes(cidade)) return false;
    }

    const regiao = normalizar(usuario.regiao);
    if (regiao) {
      const texto = normalizar(`${oportunidade.cidade} ${oportunidade.titulo}`);
      if (!texto.includes(regiao)) return false;
    }

    return true;
  });
}

// Listar oportunidades com filtros
router.get('/', (req, res) => {
  const { cidade, estado, tema, escolaridade, tipo, salarioMin, salarioMax, usuarioId } = req.query;

  const uf = String(estado || '').trim();
  if (uf && !/^[a-z]{2}$/i.test(uf)) {
    return res.status(400).json({ erro: 'Informe a sigla do estado com duas letras.' });
  }

  const minimo = salarioMin ? Number(salarioMin) : null;
  const maximo = salarioMax ? Number(salarioMax) : null;
  if ((minimo !== null && (!Number.isFinite(minimo) || minimo < 0)) ||
      (maximo !== null && (!Number.isFinite(maximo) || maximo < 0)) ||
      (minimo !== null && maximo !== null && minimo > maximo)) {
    return res.status(400).json({ erro: 'Informe uma faixa salarial válida.' });
  }

  let sql = 'SELECT * FROM oportunidades WHERE 1=1';

  if (usuarioId !== undefined) {
    const id = Number(usuarioId);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ erro: 'ID de usuário inválido.' });
    }

    try {
      const usuario = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(id);
      if (!usuario) return res.status(404).json({ erro: 'Usuário não encontrado.' });

      sql += ' ORDER BY criado_em DESC';
      const oportunidades = db.prepare(sql).all();
      return res.json(filtrarPorPesquisa(
        filtrarPorUsuario(oportunidades, usuario),
        { cidade, estado, tema, escolaridade, tipo, salarioMin, salarioMax }
      ));
    } catch (err) {
      console.error('Erro ao buscar oportunidades personalizadas:', err.message);
      return res.status(500).json({ erro: 'Não foi possível buscar as oportunidades.' });
    }
  }

  sql += ' ORDER BY criado_em DESC';

  try {
    const rows = db.prepare(sql).all();
    res.json(filtrarPorPesquisa(rows, { cidade, estado, tema, escolaridade, tipo, salarioMin, salarioMax }));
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