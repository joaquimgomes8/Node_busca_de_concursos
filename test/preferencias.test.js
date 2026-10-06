const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { after } = test;

const dbPath = path.join(os.tmpdir(), `radar-pref-${randomUUID()}.db`);
process.env.DB_PATH = dbPath;

const express = require('express');
const db = require('../database/db');
const app = express();
app.use(express.json());
app.use('/api/usuarios', require('../routes/usuarios'));

after(() => {
  db.close();
  fs.rmSync(dbPath, { force: true });
});

test('salvar preferências funciona exatamente com os campos que o painel envia (sem "tipo")', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  let r = await fetch(`${base}/api/usuarios`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'pref@example.com', senha: 'senhaSegura123' })
  });
  const { token } = await r.json();
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  // mesmo corpo que o painel monta: campos do formulário (sem tipo) + alertasEmail
  r = await fetch(`${base}/api/usuarios/preferencias`, {
    method: 'PUT', headers,
    body: JSON.stringify({
      cidade: 'Uberlândia', estado: 'MG', tema: 'professor', escolaridade: 'Superior',
      salarioMin: '', salarioMax: '', alertasEmail: false
    })
  });
  assert.equal(r.status, 200, await r.clone().text());

  r = await fetch(`${base}/api/usuarios/me`, { headers });
  const { preferencias } = await r.json();
  assert.equal(preferencias.cidade, 'Uberlândia');
  assert.equal(preferencias.tipo, '');

  // um tipo inválido continua sendo recusado
  r = await fetch(`${base}/api/usuarios/preferencias`, {
    method: 'PUT', headers,
    body: JSON.stringify({ cidade: '', estado: '', tema: '', escolaridade: '', tipo: 'Bolsa' })
  });
  assert.equal(r.status, 400);
});
