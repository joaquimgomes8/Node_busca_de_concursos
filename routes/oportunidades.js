const express = require('express');
const { timingSafeEqual } = require('node:crypto');
const router = express.Router();
const db = require('../database/db');

// Remove acentos, pontuação e deixa tudo minúsculo
function normalizar(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// Palavras sem valor para a busca ("técnico EM enfermagem" = "técnico DE enfermagem")
const PALAVRAS_IGNORADAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'para', 'no', 'na']);

// Em nomes de cidades só ignoramos de/da/do (assim "Pará" e "Paraná" continuam pesquisáveis)
const PALAVRAS_IGNORADAS_CIDADE = new Set(['de', 'da', 'do', 'das', 'dos']);

function palavrasDaBusca(texto, ignoradas = PALAVRAS_IGNORADAS) {
  return normalizar(texto)
    .split(' ')
    .filter((p) => p && !ignoradas.has(p));
}

// Tira o "s" final de palavras longas: "professores" -> "professore" ainda casa com "professor" e "professores"
function radical(palavra) {
  return palavra.length > 4 && palavra.endsWith('s') ? palavra.slice(0, -1) : palavra;
}

// Texto "embrulhado" em espaços: permite procurar palavras inteiras ou início de palavra
function embrulhar(texto) {
  return ` ${normalizar(texto)} `;
}

// Início de palavra: "enferm" casa com "enfermagem", mas "ti" NÃO casa com "atividades"
function temInicioDePalavra(textoEmbrulhado, palavra) {
  return textoEmbrulhado.includes(` ${radical(palavra)}`);
}

// Palavra inteira: "para" NÃO casa com "paraná"
function temPalavraInteira(textoEmbrulhado, palavra) {
  return textoEmbrulhado.includes(` ${palavra} `) || textoEmbrulhado.includes(` ${radical(palavra)} `);
}

// Aceita "R$ 3.500,00", "3500", "R$ 1.500,00 a R$ 3.000,00" (usa o maior valor)
function salarioNumerico(salario) {
  const achados = String(salario || '').match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/g);
  if (!achados) return null;

  const numeros = achados
    .map((n) => Number(n.replace(/\./g, '').replace(',', '.')))
    .filter(Number.isFinite);
  return numeros.length ? Math.max(...numeros) : null;
}

function prazoParaISO(prazo) {
  const m = String(prazo || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function filtrarPorPesquisa(oportunidades, filtros) {
  const palavrasCidade = palavrasDaBusca(filtros.cidade, PALAVRAS_IGNORADAS_CIDADE);
  const estado = String(filtros.estado || '').trim().toUpperCase();
  // Vários temas separados por vírgula/;/| = "qualquer um deles". Dentro de cada tema, todas as palavras precisam aparecer.
  const gruposTema = String(filtros.tema || '')
    .split(/[,;|]/)
    .map((g) => palavrasDaBusca(g))
    .filter((g) => g.length);
  const tipo = normalizar(filtros.tipo);
  const escolaridade = normalizar(filtros.escolaridade);
  const minimo = filtros.salarioMin ? Number(filtros.salarioMin) : null;
  const maximo = filtros.salarioMax ? Number(filtros.salarioMax) : null;
  const regexEstado = estado ? new RegExp(`(?:^|[^A-Z])${estado}(?=$|[^A-Z])`) : null;

  return oportunidades.filter((op) => {
    if (estado) {
      const ufDoRegistro = String(op.cidade || '').trim().toUpperCase();
      if (ufDoRegistro !== estado && !regexEstado.test(op.titulo || '')) return false;
    }

    if (palavrasCidade.length) {
      const textoLocal = embrulhar(
        [op.titulo, op.orgao, op.municipio, op.link_oficial].filter(Boolean).join(' ')
      );
      if (!palavrasCidade.every((p) => temPalavraInteira(textoLocal, p))) return false;
    }

    if (gruposTema.length) {
      const textoTema = embrulhar([op.titulo, op.orgao].filter(Boolean).join(' '));
      const casou = gruposTema.some((grupo) =>
        grupo.every((p) => temInicioDePalavra(textoTema, p))
      );
      if (!casou) return false;
    }

    if (tipo && !normalizar(op.tipo).includes(tipo)) return false;
    if (escolaridade && !normalizar(op.escolaridade).includes(escolaridade)) return false;

    if (minimo !== null || maximo !== null) {
      const salario = salarioNumerico(op.salario);
      if (salario === null || (minimo !== null && salario < minimo) ||
          (maximo !== null && salario > maximo)) return false;
    }

    return true;
  });
}

// Listar oportunidades com filtros
router.get('/', (req, res) => {
  const { cidade, estado, tema, escolaridade, tipo, salarioMin, salarioMax } = req.query;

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

  // Esconde concursos com inscrição já encerrada (mesmo que o scraper não tenha rodado hoje)
  // e mostra primeiro os que encerram mais cedo.
  const sql = `
    SELECT * FROM oportunidades
    WHERE prazo_iso IS NULL OR prazo_iso >= date('now', 'localtime')
    ORDER BY prazo_iso IS NULL, prazo_iso ASC, criado_em DESC
  `;

  try {
    const rows = db.prepare(sql).all();
    res.json(filtrarPorPesquisa(rows, { cidade, estado, tema, escolaridade, tipo, salarioMin, salarioMax }));
  } catch (err) {
    console.error('Erro ao listar oportunidades:', err);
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

// Só quem conhece a ADMIN_KEY (definida no .env do servidor) pode inserir manualmente.
// Sem ADMIN_KEY configurada, a rota fica desligada.
function exigirChaveAdmin(req, res, next) {
  const chave = process.env.ADMIN_KEY;
  if (!chave) return res.status(403).json({ erro: 'Rota desativada: defina ADMIN_KEY no servidor.' });

  const enviada = Buffer.from(String(req.get('x-admin-key') || ''));
  const esperada = Buffer.from(chave);
  if (enviada.length !== esperada.length || !timingSafeEqual(enviada, esperada)) {
    return res.status(401).json({ erro: 'Chave inválida.' });
  }
  next();
}

// (Opcional) Rota manual para inserir oportunidade — útil para testes
router.post('/', exigirChaveAdmin, (req, res) => {
  const {
    titulo, orgao, cidade, vagas, salario,
    escolaridade, prazo, data_abertura,
    link_oficial, tipo, fonte
  } = req.body;

  if (!titulo || typeof titulo !== 'string') {
    return res.status(400).json({ erro: 'Informe o título.' });
  }

  try {
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO oportunidades
      (titulo, orgao, cidade, vagas, salario, escolaridade, prazo, prazo_iso, data_abertura, link_oficial, tipo, fonte)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    // node:sqlite não aceita undefined: campos omitidos viram NULL
    const result = stmt.run(...[
      titulo, orgao, cidade, vagas, salario,
      escolaridade, prazo, prazoParaISO(prazo), data_abertura,
      link_oficial, tipo, fonte
    ].map((valor) => valor ?? null));
    res.json({ id: result.lastInsertRowid, mensagem: 'Oportunidade salva!' });
  } catch (err) {
    res.status(400).json({ erro: err.message });
  }
});

module.exports = router;
module.exports.filtrarPorPesquisa = filtrarPorPesquisa; // exportado para testes
