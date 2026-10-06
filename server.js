require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const cron = require('node-cron');

const db = require('./database/db');
const usuariosRoutes = require('./routes/usuarios');
const oportunidadesRoutes = require('./routes/oportunidades');
const { buscarOportunidades } = require('./services/scraper');
const { enviarAlertas } = require('./services/alertas');

const app = express();
const PORT = process.env.PORT || 3000;

// No Render o site fica atrás de um proxy: sem isto o limite de requisições enxerga
// o IP do proxy (igual para todos) em vez do IP de cada visitante.
app.set('trust proxy', 1);

// Cabeçalhos de segurança. 'upgrade-insecure-requests' é desligado para o site continuar
// funcionando em http://localhost durante o desenvolvimento.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'upgrade-insecure-requests': null
    }
  }
}));

// O site e a API ficam na mesma origem, então por padrão nenhuma outra origem é liberada.
// Se um dia precisar, defina CORS_ORIGIN no .env (ex.: https://meusite.com).
app.use(cors({ origin: process.env.CORS_ORIGIN || false }));
app.use(express.json({ limit: '20kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Limites de requisição
const mensagemLimite = { erro: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' };
const limiteAutenticacao = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: mensagemLimite
});
const limiteApi = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: mensagemLimite
});

app.get('/health', (req, res) => res.json({ ok: true }));

app.use('/api', limiteApi);
app.post('/api/usuarios', limiteAutenticacao);      // cadastro
app.use('/api/usuarios/login', limiteAutenticacao); // login

// Rotas da API
app.use('/api/usuarios', usuariosRoutes);
app.use('/api/oportunidades', oportunidadesRoutes);

// Página inicial
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Busca concursos e, em seguida, avisa por e-mail quem ligou os alertas
async function atualizarEAvisar() {
  await buscarOportunidades();
  await enviarAlertas();
}

function limparSessoesExpiradas() {
  try {
    const { changes } = db.prepare("DELETE FROM sessoes WHERE expira_em <= datetime('now')").run();
    if (changes) console.log(`🧹 ${changes} sessão(ões) expirada(s) removida(s).`);
  } catch (err) {
    console.error('❌ Erro ao limpar sessões expiradas:', err.message);
  }
}

// Agendamento: a cada 6 horas busca oportunidades e envia os alertas
cron.schedule('0 */6 * * *', async () => {
  console.log('🔍 Buscando novas oportunidades...');
  try {
    await atualizarEAvisar();
  } catch (err) {
    console.error('❌ Erro na atualização agendada:', err.message);
  }
  limparSessoesExpiradas();
});

// Inicia o servidor
app.listen(PORT, () => {
  console.log(`🚀 Servidor rodando em http://localhost:${PORT}`);
  limparSessoesExpiradas();
  atualizarEAvisar().catch((err) => {
    console.error('❌ Erro na busca inicial de oportunidades:', err.message);
  });
});
