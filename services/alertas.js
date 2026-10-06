const { randomBytes } = require('node:crypto');
const db = require('../database/db');
const { filtrarPorPesquisa } = require('../routes/oportunidades');

// Máximo de concursos por e-mail (os que sobrarem vão no próximo envio)
const MAX_POR_EMAIL = 15;

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

function escapar(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function baseUrl() {
  return (process.env.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

function modoTeste() {
  return process.env.ALERTAS_DRY_RUN === '1';
}

function emailConfigurado() {
  return Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_REMETENTE);
}

// Mesmas preferências que o painel usa para pesquisar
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

function oportunidadesAbertas() {
  return db.prepare(`
    SELECT * FROM oportunidades
    WHERE prazo_iso IS NULL OR prazo_iso >= date('now', 'localtime')
    ORDER BY prazo_iso IS NULL, prazo_iso ASC, criado_em DESC
  `).all();
}

// Token único e secreto de cada usuário, usado no link "cancelar alertas"
function obterTokenDescadastro(usuarioId) {
  const atual = db.prepare('SELECT token_descadastro FROM usuarios WHERE id = ?').get(usuarioId);
  if (!atual) return null;
  if (atual.token_descadastro) return atual.token_descadastro;

  const token = randomBytes(24).toString('hex'); // 48 caracteres
  db.prepare('UPDATE usuarios SET token_descadastro = ? WHERE id = ?').run(token, usuarioId);
  return token;
}

function registrarAlertas(usuarioId, oportunidades) {
  const inserir = db.prepare('INSERT OR IGNORE INTO alertas (usuario_id, oportunidade_id) VALUES (?, ?)');
  db.exec('BEGIN');
  try {
    for (const op of oportunidades) inserir.run(usuarioId, op.id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Marca como "já visto" tudo que hoje combina com as preferências do usuário,
// para que os e-mails tragam só o que for NOVO daqui para frente.
function marcarComoVistas(usuarioId) {
  const usuario = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(usuarioId);
  if (!usuario) return 0;

  const combinam = filtrarPorPesquisa(oportunidadesAbertas(), preferenciasDoUsuario(usuario));
  registrarAlertas(usuarioId, combinam);
  return combinam.length;
}

function montarEmail(usuario, oportunidades, urlDescadastro) {
  const total = oportunidades.length;
  const assunto = total === 1
    ? '1 novo concurso combina com você'
    : `${total} novos concursos combinam com você`;

  const linhasHtml = oportunidades.map((op) => {
    const detalhes = [
      op.cidade && `Estado: ${op.cidade}`,
      op.vagas && `Vagas: ${op.vagas}`,
      op.salario && `Salário: ${op.salario}`,
      op.escolaridade && `Escolaridade: ${op.escolaridade}`,
      op.prazo && `Inscrições até: ${op.prazo}`
    ].filter(Boolean).map(escapar).join(' · ');

    const titulo = escapar(op.titulo);
    const link = /^https?:\/\//i.test(op.link_oficial || '') ? escapar(op.link_oficial) : null;
    return `<li style="margin-bottom:14px">
      <strong>${link ? `<a href="${link}">${titulo}</a>` : titulo}</strong><br>
      <span style="color:#555">${detalhes}</span>
    </li>`;
  }).join('');

  const html = `<div style="font-family:Arial,sans-serif;max-width:600px">
    <h2 style="color:#003366">📡 Radar de Concursos</h2>
    <p>Olá, ${escapar(usuario.nome)}! Encontramos ${escapar(assunto.toLowerCase())}:</p>
    <ul style="padding-left:18px">${linhasHtml}</ul>
    <p><a href="${escapar(baseUrl())}/painel.html">Abrir meu painel</a></p>
    <hr>
    <p style="font-size:12px;color:#777">Você recebe este e-mail porque ativou os alertas no Radar de Concursos.
    <a href="${escapar(urlDescadastro)}">Cancelar alertas</a></p>
  </div>`;

  const texto = [
    `Olá, ${usuario.nome}! ${assunto}:`,
    '',
    ...oportunidades.map((op) =>
      `- ${op.titulo}${op.prazo ? ` (inscrições até ${op.prazo})` : ''}\n  ${op.link_oficial || ''}`),
    '',
    `Painel: ${baseUrl()}/painel.html`,
    `Cancelar alertas: ${urlDescadastro}`
  ].join('\n');

  return { assunto, html, texto };
}

// Envio pela API HTTP da Brevo (não usa SMTP, então funciona em qualquer plano de hospedagem)
async function enviarEmail({ para, nome, assunto, html, texto }) {
  if (modoTeste()) {
    console.log(`📧 [teste] Para ${para}: ${assunto}`);
    return;
  }

  const resposta = await fetch(BREVO_URL, {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY,
      'Content-Type': 'application/json',
      accept: 'application/json'
    },
    body: JSON.stringify({
      sender: {
        name: process.env.EMAIL_NOME_REMETENTE || 'Radar de Concursos',
        email: process.env.EMAIL_REMETENTE
      },
      to: [{ email: para, name: nome }],
      subject: assunto,
      htmlContent: html,
      textContent: texto
    }),
    signal: AbortSignal.timeout(15000)
  });

  if (!resposta.ok) {
    const detalhe = await resposta.text().catch(() => '');
    throw new Error(`Brevo respondeu HTTP ${resposta.status}: ${detalhe.slice(0, 200)}`);
  }
}

async function enviarAlertas() {
  const usuarios = db.prepare('SELECT * FROM usuarios WHERE alertas_email = 1').all();
  if (usuarios.length === 0) return { enviados: 0, falhas: 0 };

  if (!modoTeste() && !emailConfigurado()) {
    console.warn('⚠️ Alertas ligados, mas BREVO_API_KEY/EMAIL_REMETENTE não estão configurados; nada foi enviado.');
    return { enviados: 0, falhas: 0 };
  }

  const abertas = oportunidadesAbertas();
  let enviados = 0;
  let falhas = 0;

  for (const usuario of usuarios) {
    try {
      const jaAvisadas = new Set(
        db.prepare('SELECT oportunidade_id FROM alertas WHERE usuario_id = ?')
          .all(usuario.id).map((r) => r.oportunidade_id)
      );
      const novas = filtrarPorPesquisa(abertas, preferenciasDoUsuario(usuario))
        .filter((op) => !jaAvisadas.has(op.id))
        .slice(0, MAX_POR_EMAIL);

      if (novas.length === 0) continue;

      const token = obterTokenDescadastro(usuario.id);
      const urlDescadastro = `${baseUrl()}/api/usuarios/descadastrar?token=${token}`;
      const email = montarEmail(usuario, novas, urlDescadastro);

      await enviarEmail({ para: usuario.email, nome: usuario.nome, ...email });
      registrarAlertas(usuario.id, novas); // só registra depois de enviar com sucesso
      enviados++;
    } catch (err) {
      falhas++;
      console.error(`❌ Falha ao enviar alerta (usuário ${usuario.id}):`, err.message);
    }
  }

  console.log(`📬 Alertas: ${enviados} e-mail(s) enviado(s), ${falhas} falha(s).`);
  return { enviados, falhas };
}

module.exports = { enviarAlertas, marcarComoVistas, obterTokenDescadastro, montarEmail };
