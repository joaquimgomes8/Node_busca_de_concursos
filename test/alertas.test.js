const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { after } = test;

const dbPath = path.join(os.tmpdir(), `radar-alertas-${randomUUID()}.db`);
process.env.DB_PATH = dbPath;
process.env.BREVO_API_KEY = 'chave-de-teste';
process.env.EMAIL_REMETENTE = 'radar@example.com';
process.env.BASE_URL = 'https://radar.example.com';
process.env.ADMIN_KEY = 'segredo-admin';

const express = require('express');
const db = require('../database/db');
const { enviarAlertas } = require('../services/alertas');

const app = express();
app.use(express.json());
app.use('/api/usuarios', require('../routes/usuarios'));
app.use('/api/oportunidades', require('../routes/oportunidades'));

// fecha o banco só depois de TODOS os testes deste arquivo
after(() => {
  db.close();
  fs.rmSync(dbPath, { force: true });
});

function inserirConcurso(titulo, uf, prazoIso, link) {
  const [a, m, d] = prazoIso.split('-');
  return db.prepare(`
    INSERT INTO oportunidades (titulo, cidade, salario, escolaridade, prazo, prazo_iso, link_oficial, tipo, fonte)
    VALUES (?, ?, 'R$ 3.000,00', 'Médio', ?, ?, ?, 'Concurso', 'teste')
  `).run(titulo, uf, `${d}/${m}/${a}`, prazoIso, link).lastInsertRowid;
}

test('alertas por e-mail: só avisa o que é novo, não repete e respeita o descadastro', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const emails = [];
  const fetchOriginal = global.fetch;
  t.after(async () => {
    global.fetch = fetchOriginal;
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  // intercepta só chamadas à Brevo; o resto passa para o fetch real
  global.fetch = async (url, opcoes) => {
    if (String(url).startsWith('https://api.brevo.com/')) {
      emails.push({ url: String(url), headers: opcoes.headers, corpo: JSON.parse(opcoes.body) });
      return { ok: true, status: 201, text: async () => '' };
    }
    return fetchOriginal(url, opcoes);
  };

  const json = (body, extra = {}) => ({
    method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify(body)
  });

  // concursos que já existem antes de ligar os alertas
  inserirConcurso('Prefeitura de Uberlândia - MG', 'MG', '2099-12-31', 'https://exemplo.com/antigo');
  inserirConcurso('Concurso vencido - MG', 'MG', '2000-01-01', 'https://exemplo.com/vencido');

  let r = await fetch(`${base}/api/usuarios`, json({ email: 'ana@example.com', nome: 'Ana <b>', senha: 'senhaSegura123' }));
  const { token } = await r.json();
  const auth = { Authorization: `Bearer ${token}` };

  // alertasEmail precisa ser boolean
  r = await fetch(`${base}/api/usuarios/preferencias`, {
    ...json({ cidade: '', estado: 'MG', tema: '', tipo: '', escolaridade: '', alertasEmail: 'sim' }, auth), method: 'PUT'
  });
  assert.equal(r.status, 400);

  // liga os alertas
  r = await fetch(`${base}/api/usuarios/preferencias`, {
    ...json({ cidade: '', estado: 'MG', tema: '', tipo: '', escolaridade: '', alertasEmail: true }, auth), method: 'PUT'
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).preferencias.alertasEmail, true);

  r = await fetch(`${base}/api/usuarios/me`, { headers: auth });
  assert.equal((await r.json()).preferencias.alertasEmail, true);

  // 1) sem concurso novo: nada é enviado (o antigo foi marcado como visto)
  await enviarAlertas();
  assert.equal(emails.length, 0);

  // 2) aparecem concursos novos: um com HTML malicioso no título, um de outro estado
  inserirConcurso('Câmara <script>alert(1)</script> - MG', 'MG', '2099-11-30', 'https://exemplo.com/novo');
  inserirConcurso('TJ de São Paulo - SP', 'SP', '2099-10-30', 'https://exemplo.com/sp');
  await enviarAlertas();
  assert.equal(emails.length, 1);
  const email = emails[0];
  assert.equal(email.url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(email.headers['api-key'], 'chave-de-teste');
  assert.equal(email.corpo.sender.email, 'radar@example.com');
  assert.equal(email.corpo.to[0].email, 'ana@example.com');
  assert.match(email.corpo.subject, /1 novo concurso/);
  assert.ok(!email.corpo.htmlContent.includes('<script>'), 'HTML do título deve ser escapado');
  assert.ok(email.corpo.htmlContent.includes('&lt;script&gt;'));
  assert.ok(email.corpo.htmlContent.includes('Ana &lt;b&gt;'), 'nome também deve ser escapado');
  assert.ok(!email.corpo.htmlContent.includes('Uberlândia'), 'concurso já visto não deve voltar');
  assert.ok(!email.corpo.htmlContent.includes('São Paulo'), 'outro estado não deve entrar');
  assert.match(email.corpo.htmlContent, /descadastrar\?token=[a-f0-9]{48}/);

  // 3) rodar de novo não repete o e-mail
  await enviarAlertas();
  assert.equal(emails.length, 1);

  // 4) se o envio falhar, o concurso NÃO é marcado como avisado e é tentado de novo
  inserirConcurso('Outro concurso - MG', 'MG', '2099-09-30', 'https://exemplo.com/outro');
  global.fetch = async (url, opcoes) => String(url).startsWith('https://api.brevo.com/')
    ? { ok: false, status: 400, text: async () => 'erro simulado' }
    : fetchOriginal(url, opcoes);
  const falhou = await enviarAlertas();
  assert.equal(falhou.falhas, 1);
  global.fetch = async (url, opcoes) => {
    if (String(url).startsWith('https://api.brevo.com/')) {
      emails.push({ corpo: JSON.parse(opcoes.body) });
      return { ok: true, status: 201, text: async () => '' };
    }
    return fetchOriginal(url, opcoes);
  };
  await enviarAlertas();
  assert.equal(emails.length, 2);
  assert.ok(emails[1].corpo.htmlContent.includes('Outro concurso'));

  // 5) descadastro: GET só mostra a confirmação, POST desliga os alertas
  const tokenDesc = db.prepare('SELECT token_descadastro FROM usuarios WHERE email = ?').get('ana@example.com').token_descadastro;
  r = await fetch(`${base}/api/usuarios/descadastrar?token=${tokenDesc}`);
  assert.equal(r.status, 200);
  assert.equal(db.prepare('SELECT alertas_email FROM usuarios WHERE email = ?').get('ana@example.com').alertas_email, 1);

  r = await fetch(`${base}/api/usuarios/descadastrar?token=invalido`);
  assert.equal(r.status, 400);

  r = await fetch(`${base}/api/usuarios/descadastrar`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `token=${tokenDesc}`
  });
  assert.equal(r.status, 200);
  assert.equal(db.prepare('SELECT alertas_email FROM usuarios WHERE email = ?').get('ana@example.com').alertas_email, 0);

  inserirConcurso('Depois do descadastro - MG', 'MG', '2099-08-30', 'https://exemplo.com/depois');
  await enviarAlertas();
  assert.equal(emails.length, 2);
});

test('POST /api/oportunidades exige a ADMIN_KEY', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const corpo = JSON.stringify({ titulo: 'Manual', cidade: 'MG', link_oficial: 'https://exemplo.com/manual', prazo: '31/12/2099' });
  const enviar = (headers) => fetch(`${base}/api/oportunidades`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: corpo
  });

  assert.equal((await enviar({})).status, 401);
  assert.equal((await enviar({ 'x-admin-key': 'errada' })).status, 401);
  const ok = await enviar({ 'x-admin-key': 'segredo-admin' });
  assert.equal(ok.status, 200);
  assert.equal(db.prepare('SELECT prazo_iso FROM oportunidades WHERE titulo = ?').get('Manual').prazo_iso, '2099-12-31');
});
