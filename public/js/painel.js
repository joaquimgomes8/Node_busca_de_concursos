const formPesquisa = document.getElementById('form-pesquisa');
const campoCidade = document.getElementById('filtro-cidade');
const campoTema = document.getElementById('filtro-tema');
const campoTipo = document.getElementById('filtro-tipo');
const campoEscolaridade = document.getElementById('filtro-escolaridade');
const campoSalarioMin = document.getElementById('filtro-salario-min');
const campoSalarioMax = document.getElementById('filtro-salario-max');

async function carregarPerfil() {
  const perfil = document.getElementById('perfil-atual');
  const usuarioId = localStorage.getItem('radarUsuarioId');

  if (!usuarioId) return;

  try {
    const res = await fetch(`/api/usuarios/${encodeURIComponent(usuarioId)}`);
    if (res.status === 404) {
      localStorage.removeItem('radarUsuarioId');
      return;
    }
    if (!res.ok) throw new Error(`Erro ao carregar cadastro: HTTP ${res.status}`);

    const usuario = await res.json();
    perfil.textContent = `Perfil: ${usuario.nome}. Você pode alterar os filtros da pesquisa.`;
    campoCidade.value = usuario.cidade || '';
    campoTema.value = usuario.area || '';
    campoTipo.value = {
      concurso: 'Concurso',
      curso: 'Curso Gratuito',
      trilhas: 'Trilhas de Futuro',
      bolsa: 'Bolsa'
    }[usuario.tipo] || '';
    campoEscolaridade.value = {
      fundamental: 'Fundamental',
      medio: 'Médio',
      superior: 'Superior'
    }[usuario.escolaridade] || '';

    const faixa = String(usuario.faixa_salarial || '').match(/\d+(?:[.,]\d+)?/g);
    if (faixa) {
      campoSalarioMin.value = faixa[0].replace(',', '.');
      if (faixa[1]) campoSalarioMax.value = faixa[1].replace(',', '.');
    }
  } catch (err) {
    console.error('Não foi possível carregar o perfil:', err);
    perfil.textContent = 'Não foi possível carregar as preferências salvas. Você ainda pode pesquisar manualmente.';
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

carregarPerfil().then(() => carregarOportunidades());
