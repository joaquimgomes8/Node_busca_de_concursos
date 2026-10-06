const formPesquisa = document.getElementById('form-pesquisa');
const perfil = document.getElementById('perfil-atual');

function requisicaoAutenticada(url, opcoes = {}) {
  const token = localStorage.getItem('radarToken');
  const headers = new Headers(opcoes.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(url, { ...opcoes, headers });
}

async function validarAcesso() {
  const token = localStorage.getItem('radarToken');

  if (!token) {
    window.location.replace('/cadastro.html');
    return false;
  }

  try {
    const res = await requisicaoAutenticada('/api/usuarios/me');
    if (res.status === 401 || res.status === 404) {
      localStorage.removeItem('radarToken');
      window.location.replace('/cadastro.html');
      return false;
    }
    if (!res.ok) throw new Error(`Erro ao carregar cadastro: HTTP ${res.status}`);

    const usuario = await res.json();
    perfil.textContent = `Olá, ${usuario.nome}. Configure suas preferências de busca.`;
    Object.entries(usuario.preferencias).forEach(([chave, valor]) => {
      const campo = formPesquisa.elements.namedItem(chave);
      if (campo) campo.value = valor;
    });
    document.getElementById('alertas-email').checked = Boolean(usuario.preferencias.alertasEmail);
    return true;
  } catch (err) {
    console.error('Não foi possível validar o acesso ao painel:', err);
    perfil.textContent = 'Não foi possível validar seu acesso. Tente novamente.';
    return false;
  }
}

// Dias entre hoje e o fim das inscrições (prazoIso no formato AAAA-MM-DD)
function diasRestantes(prazoIso) {
  const m = String(prazoIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const fim = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  return Math.round((fim - hoje) / 86400000);
}

function textoDias(dias) {
  if (dias <= 0) return 'termina hoje';
  if (dias === 1) return 'falta 1 dia';
  return `faltam ${dias} dias`;
}

async function carregarOportunidades(event) {
  if (event) event.preventDefault();

  const container = document.getElementById('lista-oportunidades');
  const parametros = new URLSearchParams();

  new FormData(formPesquisa).forEach((valor, chave) => {
    const texto = String(valor).trim();
    if (texto) parametros.set(chave, texto);
  });

  container.textContent = 'Pesquisando oportunidades...';

  try {
    const query = parametros.toString();
    const res = await fetch(`/api/oportunidades${query ? `?${query}` : ''}`);
    if (!res.ok) {
      let detalhe = '';
      try { detalhe = (await res.json()).erro || ''; } catch { /* resposta não era JSON */ }
      const erroHttp = new Error(`erro ${res.status}${detalhe ? `: ${detalhe}` : ''}`);
      erroHttp.http = res.status;
      throw erroHttp;
    }

    const lista = await res.json();
    if (!Array.isArray(lista)) throw new Error('A resposta da API não contém uma lista.');

    if (lista.length === 0) {
      perfil.textContent = 'Nenhum resultado encontrado. Altere ou limpe os filtros para tentar novamente.';
      container.replaceChildren();
      return;
    }

    const cards = lista.map((op) => {
      const card = document.createElement('div');
      card.className = 'card';

      const titulo = document.createElement('h3');
      titulo.textContent = op.titulo || 'Oportunidade sem título';
      card.appendChild(titulo);

      const dias = diasRestantes(op.prazo_iso);
      if (dias !== null && dias <= 7) card.classList.add('terminando');
      else if (dias !== null && dias <= 15) card.classList.add('breve');

      [
        ['Estado', op.cidade],
        ...(op.municipio ? [['Município', op.municipio]] : []),
        ['Fonte', op.fonte],
        ['Vagas', op.vagas],
        ['Salário', op.salario],
        ['Escolaridade', op.escolaridade],
        ['Prazo', op.prazo && dias !== null ? `${op.prazo} (${textoDias(dias)})` : op.prazo]
      ].forEach(([label, valor]) => {
        const campo = document.createElement('p');
        const nome = document.createElement('strong');
        nome.textContent = `${label}: `;
        campo.append(nome, document.createTextNode(valor || '-'));
        card.appendChild(campo);
      });

      if (op.link_oficial) {
        const link = document.createElement('a');
        link.href = op.link_oficial;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = 'Ver detalhes do concurso';
        card.appendChild(link);
      }

      return card;
    });

    container.replaceChildren(...cards);
    perfil.textContent = `${lista.length} resultado(s) encontrado(s).`;
  } catch (err) {
    console.error('Não foi possível pesquisar oportunidades:', err);
    if (err.http === 429) {
      perfil.textContent = 'Muitas pesquisas em pouco tempo. Aguarde alguns minutos e tente de novo.';
    } else if (err.http === 502 || err.http === 503 || err.http === 504) {
      perfil.textContent = `O servidor está iniciando (${err.message}). Aguarde cerca de 1 minuto e tente de novo.`;
    } else if (err.http) {
      perfil.textContent = `Não foi possível pesquisar (${err.message}).`;
    } else {
      perfil.textContent = 'Não foi possível pesquisar. Verifique a conexão e tente novamente.';
    }
    container.replaceChildren();
  }
}

async function salvarPreferencias() {
  const botao = document.getElementById('salvar-preferencias');
  botao.disabled = true;

  const preferencias = Object.fromEntries(new FormData(formPesquisa));
  preferencias.alertasEmail = document.getElementById('alertas-email').checked;
  try {
    const res = await requisicaoAutenticada('/api/usuarios/preferencias', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(preferencias)
    });
    const json = await res.json();
    if (res.status === 401) {
      localStorage.removeItem('radarToken');
      window.location.replace('/cadastro.html');
      return;
    }
    if (!res.ok) throw new Error(json.erro || `Erro HTTP ${res.status}`);

    perfil.textContent = preferencias.alertasEmail
      ? `${json.mensagem} Você receberá um e-mail quando surgirem concursos novos para você.`
      : json.mensagem;
  } catch (err) {
    console.error('Não foi possível salvar as preferências:', err);
    perfil.textContent = err.message || 'Não foi possível salvar suas preferências. Tente novamente.';
  } finally {
    botao.disabled = false;
  }
}

formPesquisa.addEventListener('submit', carregarOportunidades);
document.getElementById('salvar-preferencias').addEventListener('click', salvarPreferencias);
document.getElementById('limpar-pesquisa').addEventListener('click', () => {
  formPesquisa.reset();
  carregarOportunidades();
});

document.getElementById('sair-painel').addEventListener('click', () => {
  const token = localStorage.getItem('radarToken');
  localStorage.removeItem('radarToken');
  if (!token) {
    window.location.replace('/cadastro.html');
    return;
  }

  fetch('/api/usuarios/sessao', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  }).catch((err) => console.error('Não foi possível encerrar a sessão no servidor:', err))
    .finally(() => window.location.replace('/cadastro.html'));
});

validarAcesso().then((temAcesso) => {
  if (temAcesso) carregarOportunidades();
});
