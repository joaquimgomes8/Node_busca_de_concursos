const express = require('express');
const { randomBytes, scrypt, timingSafeEqual, createHash } = require('node:crypto');
const { promisify } = require('node:util');
const db = require('../database/db');

const router = express.Router();
const scryptAsync = promisify(scrypt);
const TIPOS = new Set(['', 'Concurso', 'Curso Gratuito', 'Trilhas de Futuro', 'Bolsa']);
const ESCOLARIDADES = new Set(['', 'Fundamental', 'Médio', 'Técnico', 'Superior']);

function preferenciasDoUsuario(usuario) {
  return {
    cidade: usuario.cidade || '',
    estado: usuario.regiao || '',
    tema: usuario.area || '',
    tipo: usuario.tipo || '',
    escolaridade: usuario.escolaridade || '',
    salarioMin: usuario.salario_min ?? '',
    salarioMax: usuario.salario_max ?? ''
  };
}

async function criarHashSenha(senha) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scryptAsync(senha, salt, 64);
  return `${salt}:${hash.toString('hex')}`;
}

async function verificarSenha(senha, senhaHash) {
  if (typeof senhaHash !== 'string') return false;
  const [salt, hashHex] = senhaHash.split(':');
  if (!salt || !/^[a-f\d]{128}$/i.test(hashHex || '')) return false;

  const hashSalvo = Buffer.from(hashHex, 'hex');
  const hashInformado = await scryptAsync(senha, salt, hashSalvo.length);
  return timingSafeEqual(hashSalvo, hashInformado);
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function tokenDaRequisicao(req) {
  const cabecalho = req.get('authorization') || '';
  const correspondencia = cabecalho.match(/^Bearer ([a-f\d]{64})$/i);
  return correspondencia ? correspondencia[1] : null;
}

function autenticar(req, res, next) {
  const token = tokenDaRequisicao(req);
  if (!token) return res.status(401).json({ erro: 'Faça login para continuar.' });

  try {
    const sessao = db.prepare(`
      SELECT usuarios.id, usuarios.nome, usuarios.email
      FROM sessoes
      JOIN usuarios ON usuarios.id = sessoes.usuario_id
      WHERE sessoes.token_hash = ? AND sessoes.expira_em > datetime('now')
    `).get(hashToken(token));

    if (!sessao) return res.status(401).json({ erro: 'Sua sessão expirou. Entre novamente.' });
    req.usuario = sessao;
    req.tokenHash = hashToken(token);
    next();
  } catch (err) {
    console.error('Erro ao validar sessão:', err.message);
    res.status(500).json({ erro: 'Não foi possível validar sua sessão.' });
  }
}

async function iniciarSessao(usuarioId, res) {
  const token = randomBytes(32).toString('hex');
  db.prepare(`
    INSERT INTO sessoes (token_hash, usuario_id, expira_em)
    VALUES (?, ?, datetime('now', '+30 days'))
  `).run(hashToken(token), usuarioId);
  res.json({ token, id: usuarioId });
}

router.post('/', async (req, res) => {
  const { nome, email, senha } = req.body || {};
  const emailNormalizado = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const nomeInformado = typeof nome === 'string' ? nome.trim() : '';

  if (!emailNormalizado || typeof senha !== 'string') {
    return res.status(400).json({ erro: 'E-mail e senha são obrigatórios.' });
  }
  if (emailNormalizado.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalizado)) {
    return res.status(400).json({ erro: 'Informe um e-mail válido.' });
  }
  if (senha.length < 8 || senha.length > 128) {
    return res.status(400).json({ erro: 'A senha deve ter entre 8 e 128 caracteres.' });
  }
  if (nomeInformado.length > 100) {
    return res.status(400).json({ erro: 'O nome deve ter no máximo 100 caracteres.' });
  }

  try {
    const senhaHash = await criarHashSenha(senha);
    let usuario = db.prepare('SELECT id, nome, password_hash FROM usuarios WHERE email = ?').get(emailNormalizado);

    if (usuario && usuario.password_hash) {
      return res.status(409).json({ erro: 'Este e-mail já está cadastrado. Entre na sua conta.' });
    }

    if (usuario) {
      db.prepare('UPDATE usuarios SET password_hash = ?, nome = ? WHERE id = ?')
        .run(senhaHash, nomeInformado || usuario.nome, usuario.id);
    } else {
      const nomeUsuario = nomeInformado || emailNormalizado.split('@')[0];
      const result = db.prepare(
        'INSERT INTO usuarios (nome, email, password_hash) VALUES (?, ?, ?)'
      ).run(nomeUsuario, emailNormalizado, senhaHash);
      usuario = { id: result.lastInsertRowid };
    }

    await iniciarSessao(usuario.id, res);
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT_UNIQUE' || err.errcode === 2067) {
      return res.status(409).json({ erro: 'Este e-mail já está cadastrado. Entre na sua conta.' });
    }
    console.error('Erro ao cadastrar usuário:', err.message);
    res.status(500).json({ erro: 'Não foi possível cadastrar o usuário.' });
  }
});

router.post('/login', async (req, res) => {
  const { email, senha } = req.body || {};
  const emailNormalizado = typeof email === 'string' ? email.trim().toLowerCase() : '';

  if (!emailNormalizado || typeof senha !== 'string' || senha.length > 128) {
    return res.status(400).json({ erro: 'Informe seu e-mail e senha.' });
  }

  try {
    const usuario = db.prepare(
      'SELECT id, password_hash FROM usuarios WHERE email = ?'
    ).get(emailNormalizado);

    if (!usuario || !(await verificarSenha(senha, usuario.password_hash))) {
      return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });
    }

    await iniciarSessao(usuario.id, res);
  } catch (err) {
    console.error('Erro ao autenticar usuário:', err.message);
    res.status(500).json({ erro: 'Não foi possível entrar na conta.' });
  }
});

router.use(autenticar);

router.get('/me', (req, res) => {
  try {
    const usuario = db.prepare(`
      SELECT id, nome, email, cidade, regiao, escolaridade, area, tipo, salario_min, salario_max
      FROM usuarios WHERE id = ?
    `).get(req.usuario.id);
    if (!usuario) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    res.json({ id: usuario.id, nome: usuario.nome, email: usuario.email, preferencias: preferenciasDoUsuario(usuario) });
  } catch (err) {
    console.error('Erro ao carregar usuário:', err.message);
    res.status(500).json({ erro: 'Não foi possível carregar seus dados.' });
  }
});

router.put('/preferencias', (req, res) => {
  const entrada = req.body || {};
  const camposTexto = ['cidade', 'estado', 'tema', 'tipo', 'escolaridade'];
  const filtros = {};

  for (const campo of camposTexto) {
    if (typeof entrada[campo] !== 'string') {
      return res.status(400).json({ erro: `O campo ${campo} deve ser um texto.` });
    }
    filtros[campo] = entrada[campo].trim();
  }

  filtros.estado = filtros.estado.toUpperCase();
  if (filtros.cidade.length > 100 || filtros.tema.length > 200) {
    return res.status(400).json({ erro: 'Cidade e tema devem respeitar o limite de caracteres.' });
  }
  if (filtros.estado && !/^[A-Z]{2}$/.test(filtros.estado)) {
    return res.status(400).json({ erro: 'Informe a sigla do estado com duas letras.' });
  }
  if (!TIPOS.has(filtros.tipo) || !ESCOLARIDADES.has(filtros.escolaridade)) {
    return res.status(400).json({ erro: 'Tipo ou escolaridade inválidos.' });
  }

  function lerSalario(valor, campo) {
    if (valor === null || valor === undefined) return null;
    if (typeof valor === 'string' && !valor.trim()) return null;
    if (typeof valor !== 'number' && typeof valor !== 'string') {
      throw new Error(`Informe um valor válido para ${campo}.`);
    }
    const numero = Number(valor);
    if (!Number.isFinite(numero) || numero < 0) {
      throw new Error(`Informe um valor válido para ${campo}.`);
    }
    return numero;
  }

  let salarioMin;
  let salarioMax;
  try {
    salarioMin = lerSalario(entrada.salarioMin, 'salário mínimo');
    salarioMax = lerSalario(entrada.salarioMax, 'salário máximo');
  } catch (err) {
    return res.status(400).json({ erro: err.message });
  }
  if (salarioMin !== null && salarioMax !== null && salarioMin > salarioMax) {
    return res.status(400).json({ erro: 'O salário mínimo não pode ser maior que o máximo.' });
  }

  try {
    db.prepare(`
      UPDATE usuarios
      SET cidade = ?, regiao = ?, area = ?, tipo = ?, escolaridade = ?, salario_min = ?, salario_max = ?
      WHERE id = ?
    `).run(
      filtros.cidade, filtros.estado, filtros.tema, filtros.tipo,
      filtros.escolaridade, salarioMin, salarioMax, req.usuario.id
    );
    res.json({ mensagem: 'Preferências salvas.', preferencias: { ...filtros, salarioMin, salarioMax } });
  } catch (err) {
    console.error('Erro ao salvar preferências:', err.message);
    res.status(500).json({ erro: 'Não foi possível salvar suas preferências.' });
  }
});

router.delete('/sessao', (req, res) => {
  try {
    db.prepare('DELETE FROM sessoes WHERE token_hash = ?').run(req.tokenHash);
    res.json({ mensagem: 'Sessão encerrada.' });
  } catch (err) {
    console.error('Erro ao encerrar sessão:', err.message);
    res.status(500).json({ erro: 'Não foi possível encerrar a sessão.' });
  }
});

module.exports = router;
