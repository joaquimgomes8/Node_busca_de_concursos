const axios = require('axios');
const cheerio = require('cheerio');
const db = require('../database/db');

// Listagens públicas de oportunidades em Minas Gerais
const FONTES = [
  {
    nome: 'Ache Concursos - Minas Gerais',
    url: 'https://www.acheconcursos.com.br/concursos/minas-gerais',
    tipo: 'Concurso'
  }
];

function prazoExpirado(prazo) {
  const [dia, mes, ano] = prazo.split('/').map(Number);
  const dataPrazo = new Date(ano, mes - 1, dia);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  return !Number.isNaN(dataPrazo.getTime()) && dataPrazo < hoje;
}

async function buscarOportunidades() {
  for (const fonte of FONTES) {
    try {
      console.log(`🌐 Acessando: ${fonte.nome}`);
      const { data } = await axios.get(fonte.url, { timeout: 10000 });
      const $ = cheerio.load(data);
      const concursos = $('.tbl-data a');

      if (concursos.length === 0) {
        console.warn(`⚠️ Nenhum concurso encontrado em ${fonte.nome}; a estrutura da página pode ter mudado.`);
        continue;
      }

      const inserir = db.prepare(`
        INSERT OR IGNORE INTO oportunidades
        (titulo, orgao, cidade, vagas, salario, escolaridade, prazo, link_oficial, tipo, fonte)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const atualizar = db.prepare(`
        UPDATE oportunidades
        SET vagas = ?, salario = ?, escolaridade = ?, prazo = ?
        WHERE link_oficial = ?
      `);
      const removerExpirados = db.prepare(`
        DELETE FROM oportunidades
        WHERE fonte = ? AND tipo = ? AND prazo LIKE '__/__/____'
          AND date(substr(prazo, 7, 4) || '-' || substr(prazo, 4, 2) || '-' || substr(prazo, 1, 2)) < date(?)
      `);
      const hoje = new Date();
      const dataHoje = [
        hoje.getFullYear(),
        String(hoje.getMonth() + 1).padStart(2, '0'),
        String(hoje.getDate()).padStart(2, '0')
      ].join('-');
      let importados = 0;

      concursos.each((i, el) => {
        const titulo = $(el).find('.titulo').text().trim() || $(el).text().trim();
        const link = $(el).attr('href');
        const linha = $(el).closest('tr');

        if (!titulo || !link) return;

        const linkCompleto = new URL(link, fonte.url).href;
        const vagas = linha.find('.numero_vagas').text().trim();
        const salario = linha.find('.sal_max').text().trim();
        const escolaridade = linha.find('.vagas').text().trim().replace(/^Nível:\s*/i, '');
        const prazo = linha.find('.inscricao_fim').text().trim();

        if (prazoExpirado(prazo)) return;

        const resultado = inserir.run(
          titulo, null, 'MG', vagas, salario, escolaridade,
          prazo, linkCompleto, fonte.tipo, fonte.nome
        );
        if (resultado.changes) {
          importados += resultado.changes;
        } else {
          atualizar.run(vagas, salario, escolaridade, prazo, linkCompleto);
        }
      });

      const expirados = removerExpirados.run(fonte.nome, fonte.tipo, dataHoje).changes;
      db.prepare('UPDATE oportunidades SET orgao = NULL WHERE fonte = ? AND tipo = ?')
        .run(fonte.nome, fonte.tipo);
      console.log(`✅ ${importados} concursos importados; ${expirados} expirados removidos de ${fonte.nome}`);
    } catch (err) {
      console.error(`❌ Erro em ${fonte.nome}:`, err.message);
    }
  }
}

module.exports = { buscarOportunidades };