const formCadastro = document.getElementById('form-cadastro');
const formLogin = document.getElementById('form-login');
const mensagem = document.getElementById('msg');
const titulo = document.getElementById('titulo-acesso');

function mostrarFormulario(tipo) {
  const cadastroAtivo = tipo === 'cadastro';
  formCadastro.hidden = !cadastroAtivo;
  formLogin.hidden = cadastroAtivo;
  titulo.textContent = cadastroAtivo ? 'Crie sua conta' : 'Acesse sua conta';
  mensagem.textContent = '';
}

async function enviarAcesso(event, endpoint) {
  event.preventDefault();
  const form = event.currentTarget;
  const dados = Object.fromEntries(new FormData(form));

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dados)
    });
    const json = await res.json();

    if (!res.ok) {
      mensagem.textContent = json.erro || 'Não foi possível autenticar.';
      return;
    }

    localStorage.setItem('radarToken', json.token);
    window.location.assign('/painel.html');
  } catch (err) {
    mensagem.textContent = 'Não foi possível conectar ao servidor. Tente novamente.';
    console.error('Erro ao autenticar usuário:', err);
  }
}

formCadastro.addEventListener('submit', (event) => enviarAcesso(event, '/api/usuarios'));
formLogin.addEventListener('submit', (event) => enviarAcesso(event, '/api/usuarios/login'));
document.getElementById('mostrar-login').addEventListener('click', () => mostrarFormulario('login'));
document.getElementById('mostrar-cadastro').addEventListener('click', () => mostrarFormulario('cadastro'));