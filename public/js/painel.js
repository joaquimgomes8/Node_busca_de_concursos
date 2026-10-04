async function carregarOportunidades() {
  const container = document.getElementById('lista-oportunidades');

  try {
    const res = await fetch('/api/oportunidades?tipo=Concurso');
    if (!res.ok) throw new Error(`Erro HTTP ${res.status}`);

    const lista = await res.json();
    if (!Array.isArray(lista)) throw new Error('A resposta da API não contém uma lista.');

    if (lista.length === 0) {
      container.textContent = 'Nenhum concurso encontrado no momento.';
      return;
    }

    const cards = lista.map((op) => {
      const card = document.createElement('div');
      card.className = 'card';

      const titulo = document.createElement('h3');
      titulo.textContent = op.titulo || 'Concurso sem título';
      card.appendChild(titulo);

      [
        ['Estado', op.cidade],
        ['Fonte', op.fonte],
        ['Vagas', op.vagas],
        ['Salário', op.salario],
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
  } catch (err) {
    console.error('Não foi possível carregar os concursos:', err);
    container.textContent = 'Não foi possível carregar os concursos. Tente atualizar a página.';
  }
}

carregarOportunidades();