const formPesquisa = document.getElementById('form-pesquisa');

async function validarAcesso() {
  const perfil = document.getElementById('perfil-atual');
  const usuarioId = localStorage.getItem('radarUsuarioId');

  if (!usuarioId) {
    window.location.replace('/cadastro.html');
    return false;
  }

  try {
    const res = await fetch(`/api/usuarios/${encodeURIComponent(usuarioId)}`);
    if (res.status === 404) {
      localStorage.removeItem('radarUsuarioId');
      window.location.replace('/cadastro.html');
      return false;
    }
    if (!res.ok) throw new Error(`Erro ao carregar cadastro: HTTP ${res.status}`);

    const usuario = await res.json();
    perfil.textContent = `Olá, ${usuario.nome}. Configure a pesquisa pelos filtros abaixo.`;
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
  const perfil = document.getElementById('perfil-atual');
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

formPesquisa.addEventListener('submit', carregarOportunidades);
document.getElementById('limpar-pesquisa').addEventListener('click', () => {
  formPesquisa.reset();
  carregarOportunidades();
});

document.getElementById('sair-painel').addEventListener('click', () => {
  localStorage.removeItem('radarUsuarioId');
  window.location.replace('/cadastro.html');
});

validarAcesso().then((temAcesso) => {
  if (temAcesso) carregarOportunidades();
});
