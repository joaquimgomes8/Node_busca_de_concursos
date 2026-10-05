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
    return true;
  } catch (err) {
    console.error('Não foi possível validar o acesso ao painel:', err);
    perfil.textContent = 'Não foi possível validar seu acesso. Tente novamente.';
    return false;
  }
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
    if (!res.ok) throw new Error(`Erro HTTP ${res.status}`);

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

      [
        ['Estado', op.cidade],
        ['Fonte', op.fonte],
        ['Vagas', op.vagas],
        ['Salário', op.salario],
        ['Escolaridade', op.escolaridade],
        ['Prazo', op.prazo]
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
    perfil.textContent = 'Não foi possível pesquisar. Verifique a conexão e tente novamente.';
    container.replaceChildren();
  }
}

async function salvarPreferencias() {
  const botao = document.getElementById('salvar-preferencias');
  botao.disabled = true;

  const preferencias = Object.fromEntries(new FormData(formPesquisa));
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

    perfil.textContent = json.mensagem;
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
