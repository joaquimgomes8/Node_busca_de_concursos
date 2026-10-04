document.getElementById('form-cadastro').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const dados = Object.fromEntries(new FormData(form));

  try {
    const res = await fetch('/api/usuarios', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dados)
    });
    const json = await res.json();
    const mensagem = document.getElementById('msg');

    if (!res.ok) {
      mensagem.textContent = json.erro || 'Não foi possível cadastrar o usuário.';
      return;
    }

    mensagem.textContent = json.mensagem || 'Usuário cadastrado!';
    localStorage.setItem('radarUsuarioId', String(json.id));
    window.location.assign('/painel.html');
  } catch (err) {
    document.getElementById('msg').textContent = 'Erro ao cadastrar.';
    console.error('Erro ao enviar cadastro:', err);
  }
});