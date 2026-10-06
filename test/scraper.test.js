const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { after } = test;

const dbPath = path.join(os.tmpdir(), `radar-scraper-${randomUUID()}.db`);
process.env.DB_PATH = dbPath;

const db = require('../database/db');
const { extrairLocal } = require('../services/scraper');

after(() => {
  db.close();
  fs.rmSync(dbPath, { force: true });
});

test('extrairLocal separa órgão e município das manchetes do Ache', () => {
  const casos = [
    ['Prefeitura de Rubelita-MG abre 202 vagas em novo processo seletivo', 'Prefeitura de Rubelita', 'Rubelita'],
    ['Prefeitura de São João del-Rei-MG abre concurso', 'Prefeitura de São João del-Rei', 'São João del-Rei'],
    ['Câmara de Jacuí-MG abre vagas para Auxiliar Administrativo', 'Câmara de Jacuí', 'Jacuí'],
    ['Edital Capinópolis-MG 2026: Câmara Municipal abre cinco vagas', 'Câmara Municipal de Capinópolis', 'Capinópolis'],
    ['Concurso Prefeitura Guarulhos-SP 2026: Sai edital com 200 vagas', 'Prefeitura de Guarulhos', 'Guarulhos'],
    ['Concurso Prefeitura de Ipaba-MG 2026: Inscrição até outubro', 'Prefeitura de Ipaba', 'Ipaba'],
    ['Concurso UFVJM-MG: Edital 101/2026 abre 24 vagas para professores', 'UFVJM', null],
    ['Edital Concurso UNILA-PR abre vaga para Professores', 'UNILA', null],
    ['UFV-MG abre processo seletivo com salário de R$ 4.967', 'UFV', null],
    ['Concurso UFMG 2026 abre vaga para Professor', 'UFMG', null],
    ['Concurso SAAEB de Brotas-SP é aberto com salários de até R$ 6,1 mil', 'SAAEB de Brotas', 'Brotas'],
    ['Concurso IPAM Caxias do Sul-RS 2026: Sai edital', 'IPAM Caxias do Sul', null],
    ['Prefeitura mineira abre concurso com 125 vagas', null, null]
  ];

  for (const [titulo, orgao, municipio] of casos) {
    assert.deepEqual(extrairLocal(titulo), { orgao, municipio }, titulo);
  }
});

test('extrairLocal nunca devolve a manchete inteira nos campos', () => {
  const { orgao, municipio } = extrairLocal('Prefeitura de Lagoa Santa-MG abre processo seletivo com 277 vagas');
  assert.ok(!/abre|vagas|\d/.test(`${orgao} ${municipio}`));
});
