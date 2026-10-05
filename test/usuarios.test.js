const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const dbPath = path.join(os.tmpdir(), `radar-auth-${randomUUID()}.db`);
process.env.DB_PATH = dbPath;

const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/usuarios', require('../routes/usuarios'));
const db = require('../database/db');

test('cadastro, login e preferências exigem e mantêm a sessão autenticada', async (t) => {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    db.close();
    fs.rmSync(dbPath, { force: true });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const request = (url, options) => fetch(`${baseUrl}${url}`, options);
  const jsonOptions = (body) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  let response = await request('/api/usuarios', jsonOptions({
    email: 'teste@example.com',
    senha: 'senhaSegura123'
  }));
  assert.equal(response.status, 200);
  const cadastro = await response.json();
  assert.equal(typeof cadastro.token, 'string');
  assert.notEqual(
    db.prepare('SELECT password_hash FROM usuarios WHERE email = ?').get('teste@example.com').password_hash,
    'senhaSegura123'
  );

  response = await request('/api/usuarios/me');
  assert.equal(response.status, 401);

  response = await request('/api/usuarios/login', jsonOptions({
    email: 'teste@example.com',
    senha: 'senhaErrada123'
  }));
  assert.equal(response.status, 401);

  response = await request('/api/usuarios/login', jsonOptions({
    email: 'TESTE@example.com',
    senha: 'senhaSegura123'
  }));
  assert.equal(response.status, 200);
  const login = await response.json();
  const headers = {
    Authorization: `Bearer ${login.token}`,
    'Content-Type': 'application/json'
  };

  response = await request('/api/usuarios/preferencias', {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      cidade: 'Belo Horizonte',
      estado: 'mg',
      tema: 'professor',
      tipo: 'Concurso',
      escolaridade: 'Superior',
      salarioMin: '2000',
      salarioMax: '5000'
    })
  });
  assert.equal(response.status, 200);

  response = await request('/api/usuarios/me', { headers });
  const perfil = await response.json();
  assert.equal(perfil.preferencias.cidade, 'Belo Horizonte');
  assert.equal(perfil.preferencias.estado, 'MG');
  assert.equal(perfil.preferencias.salarioMin, 2000);
  assert.equal(perfil.preferencias.salarioMax, 5000);
  assert.equal(Object.hasOwn(perfil, 'password_hash'), false);

  response = await request('/api/usuarios/preferencias', {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      cidade: '',
      estado: '',
      tema: '',
      tipo: '',
      escolaridade: '',
      salarioMin: '6000',
      salarioMax: '5000'
    })
  });
  assert.equal(response.status, 400);

  response = await request('/api/usuarios/sessao', { method: 'DELETE', headers });
  assert.equal(response.status, 200);
  response = await request('/api/usuarios/me', { headers });
  assert.equal(response.status, 401);

  db.prepare('INSERT INTO usuarios (nome, email) VALUES (?, ?)').run('Usuário antigo', 'antigo@example.com');
  response = await request('/api/usuarios', jsonOptions({
    email: 'antigo@example.com',
    senha: 'senhaSegura123'
  }));
  assert.equal(response.status, 200);
  const sessaoAntiga = await response.json();
  response = await request('/api/usuarios/me', {
    headers: { Authorization: `Bearer ${sessaoAntiga.token}` }
  });
  const perfilAntigo = await response.json();
  assert.equal(perfilAntigo.nome, 'Usuário antigo');
});
