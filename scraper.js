const axios = require('axios');
const cheerio = require('cheerio');
const db = require('../database/db');

// Listagem pública de concursos abertos em todo o Brasil
const FONTES = [
  {
    nome: 'Ache Concursos - Brasil',
    url: 'https://www.acheconcursos.com.br/concursos-abertos',
    tipo: 'Concurso'
  }
];

const ESTADOS_POR_SLUG = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito-federal': 'DF',
  'espirito-santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato-grosso': 'MT',
  'mato-grosso-do-sul': 'MS',
  'minas-gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio-de-janeiro': 'RJ',
  'rio-grande-do-norte': 'RN',
  'rio-grande-do-sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa-catarina': 'SC',
  'sao-paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO'
};

const SIGLAS_ESTADOS = Object.values(ESTADOS_POR_SLUG);

function obterEstado(link, titulo) {
  const caminho = new URL(link).pathname;
  const slug = caminho.match(/\/concursos-([^/]+)\//)?.[1];
  if (slug && ESTADOS_POR_SLUG[slug]) return ESTADOS_POR_SLUG[slug];

  const siglaNoTitulo = titulo.match(
    new RegExp(`(?:^|[\\s(/-])(${SIGLAS_ESTADOS.join('|')})(?=$|[\\s).,/-])`)
  );
  return siglaNoTitulo?.[1] || null;
}

function prazoExpirado(prazo) {
  const [dia, mes, ano] = prazo.split('/').map(Number);
  const dataPrazo = new Date(ano, mes - 1, dia);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  return !Number.isNaN(dataPrazo.getTime()) && dataPrazo < hoje;
}

// "31/12/2026" -> "2026-12-31" (formato que permite ordenar/filtrar no banco)
function prazoParaISO(prazo) {
  const [dia, mes, ano] = prazo.split('/');
  return `${ano}-${mes}-${dia}`;
}

// Heurística: tenta separar órgão e município a partir do título.
// Ex.: "Prefeitura de Uberlândia - MG" -> orgao "Prefeitura de Uberlândia", municipio "Uberlândia"
function extrairLocal(titulo, uf) {
  const orgao = titulo
    .replace(new RegExp(`\\s*[-/(]\\s*${uf}\\)?\\s*$`), '')
    .trim();

  const m = orgao.match(
    /^(?:prefeitura(?:\s+municipal)?|c[aâ]mara(?:\s+municipal)?|c[aâ]mara\s+de\s+vereadores)\s+d[eao]s?\s+(.+)$/i
  );
  return { orgao: orgao || null, municipio: m ? m[1].trim() : null };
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

      // Map por link: evita o mesmo concurso aparecer duas vezes
      // (acontece quando a linha da tabela tem mais de um <a>)
      const itensPorLink = new Map();
      const descartados = { semLinha: 0, semPrazo: 0, semEstado: 0, lixo: 0, expirado: 0 };

      concursos.each((i, el) => {
        const titulo = $(el).find('.titulo').text().trim() || $(el).text().trim();
        const link = $(el).attr('href');
        const linha = $(el).closest('tr');

        if (!titulo || !link) return;

        const linkCompleto = new URL(link, fonte.url).href;
        if (itensPorLink.has(linkCompleto)) return;

        if (!linha.length) { descartados.semLinha++; return; }
        if (/perguntas frequentes|manual do aluno/i.test(titulo) ||
            /\.(pdf|docx?)(?:$|\?)/i.test(link)) { descartados.lixo++; return; }

        const vagas = linha.find('.numero_vagas').text().trim();
        let salario = linha.find('.sal_max').text().trim();
        if (salario === '-') salario = '';          // salário não informado NÃO elimina o concurso
        const escolaridade = linha.find('.vagas').text().trim().replace(/^Nível:\s*/i, '');
        const prazo = linha.find('.inscricao_fim').text().trim();
        const estado = obterEstado(linkCompleto, titulo);

        if (!/^\d{2}\/\d{2}\/\d{4}$/.test(prazo)) { descartados.semPrazo++; return; }
        if (!estado) { descartados.semEstado++; return; }
        if (prazoExpirado(prazo)) { descartados.expirado++; return; }

        const { orgao, municipio } = extrairLocal(titulo, estado);

        itensPorLink.set(linkCompleto, {
          titulo, orgao, municipio, estado, vagas, salario, escolaridade,
          prazo, prazoISO: prazoParaISO(prazo), linkCompleto
        });
      });

      const itens = [...itensPorLink.values()];
      console.log(`ℹ️ Descartados: ${JSON.stringify(descartados)}`);

      if (itens.length === 0) {
        console.warn(`⚠️ Nenhum concurso válido com estado identificado em ${fonte.nome}; banco não alterado.`);
        continue;
      }

      const atualizar = db.prepare(`
        UPDATE oportunidades
        SET titulo = ?, orgao = ?, municipio = ?, cidade = ?, vagas = ?, salario = ?,
            escolaridade = ?, prazo = ?, prazo_iso = ?, tipo = ?, fonte = ?
        WHERE link_oficial = ?
      `);
      const inserir = db.prepare(`
        INSERT INTO oportunidades
        (titulo, orgao, municipio, cidade, vagas, salario, escolaridade, prazo, prazo_iso, link_oficial, tipo, fonte)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const removerAntigos = db.prepare(`
        DELETE FROM oportunidades
        WHERE (fonte = ? OR fonte = 'Ache Concursos - Minas Gerais')
          AND link_oficial NOT IN (${itens.map(() => '?').join(', ')})
      `);
      let atualizados = 0;
      let novos = 0;

      db.exec('BEGIN');
      try {
        for (const item of itens) {
          const resultado = atualizar.run(
            item.titulo, item.orgao, item.municipio, item.estado, item.vagas, item.salario,
            item.escolaridade, item.prazo, item.prazoISO, fonte.tipo, fonte.nome,
            item.linkCompleto
          );
          if (resultado.changes) {
            atualizados++;
          } else {
            inserir.run(
              item.titulo, item.orgao, item.municipio, item.estado, item.vagas, item.salario,
              item.escolaridade, item.prazo, item.prazoISO, item.linkCompleto,
              fonte.tipo, fonte.nome
            );
            novos++;
          }
        }

        const removidos = removerAntigos.run(
          fonte.nome,
          ...itens.map((item) => item.linkCompleto)
        ).changes;
        db.exec('COMMIT');
        console.log(`✅ ${itens.length} concursos sincronizados (${novos} novos, ${atualizados} atualizados, ${removidos} antigos removidos).`);
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    } catch (err) {
      console.error(`❌ Erro em ${fonte.nome}:`, err.message);
    }
  }
}

module.exports = { buscarOportunidades };
