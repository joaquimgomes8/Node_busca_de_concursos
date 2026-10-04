require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const cron = require('node-cron');

const usuariosRoutes = require('./routes/usuarios');
const oportunidadesRoutes = require('./routes/oportunidades');
const { buscarOportunidades } = require('./services/scraper');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Rotas da API
app.use('/api/usuarios', usuariosRoutes);
app.use('/api/oportunidades', oportunidadesRoutes);

// Página inicial
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Agendamento: busca oportunidades a cada 6 horas
cron.schedule('0 */6 * * *', async () => {
  console.log('🔍 Buscando novas oportunidades...');
  await buscarOportunidades();
});

// Inicia o servidor
app.listen(PORT, () => {
  console.log(`🚀 Servidor rodando em http://localhost:${PORT}`);
  buscarOportunidades().catch((err) => {
    console.error('❌ Erro na busca inicial de oportunidades:', err.message);
  });
});