const axios = require('axios');
const cheerio = require('cheerio');
const db = require('../database/db');

// Exemplo de fontes oficiais de MG
const FONTES = [
  {
    nome: 'Trilhas de Futuro',
    url: 'https://www.trilhasdefuturo.mg.gov.br',
    tipo: 'Curso Gratuito'
  },
  {
    nome: 'Governo de MG - Concursos',
    url: 'https://www.mg.gov.br/concursos',
    tipo: 'Concurso'
  }
];

async function buscarOportunidades() {
  for (const fonte of FONTES) {
    try {
      console.log(`🌐 Acessando: ${fonte.nome}`);
      const { data } = await axios.get(fonte.url, { timeout: 10000 });
      const $ = cheerio.load(data);

      // ⚠️ Aqui você adapta o seletor para cada site
      // Exemplo genérico: pega títulos de links
      $('a').each((i, el) => {
        const titulo = $(el).text().trim();
        const link = $(el).attr('href');

        if (!titulo || !link || titulo.length < 10) return;

        const linkCompleto = link.startsWith('http')
          ? link
          : new URL(link, fonte.url).href;

        // Salva no banco (ignora duplicados)
        db.run(
          `INSERT OR IGNORE INTO oportunidades 
           (titulo, orgao, cidade, link_oficial, tipo, fonte)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [titulo, fonte.nome, 'MG', linkCompleto, fonte.tipo, fonte.nome],
          (err) => {
            if (err) console.error('Erro ao salvar:', err.message);
          }
        );
      });

      console.log(`✅ ${fonte.nome} processado`);
    } catch (err) {
      console.error(`❌ Erro em ${fonte.nome}:`, err.message);
    }
  }
}

module.exports = { buscarOportunidades };