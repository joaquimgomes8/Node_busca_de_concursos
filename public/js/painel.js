async function carregarOportunidades() {
  const res = await fetch('/api/oportunidades');
  const lista = await res.json();
  const container = document.getElementById('lista-oportunidades');

  if (lista.length === 0) {
    container.innerHTML = '<p>Nenhuma oportunidade encontrada ainda.</p>';
    return;
  }

  container.innerHTML = lista.map(op => `
    <div class="card">
      <h3>${op.titulo}</h3>
      <p><strong>Órgão:</strong> ${op.orgao || '-'}</p>
      <p><strong>Cidade:</strong> ${op.cidade || '-'}</p>
      <p><strong>Tipo:</strong> ${op.tipo || '-'}</p>
      <p><strong>Prazo:</strong> ${op.prazo || '-'}</p>
      <a href="${op.link_oficial}" target="_blank">Ver inscrição oficial</a>
    </div>
  `).join('');
}

carregarOportunidades();