import { login, currentUser } from '../api.js';
import { h, icon, field, alert, setChildren } from '../ui.js';

export async function render({ navigate, setUser }) {
  const user = h('input', { type: 'text', name: 'username', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' });
  const pass = h('input', { type: 'password', name: 'password', autocomplete: 'current-password' });

  // Mostrar/ocultar senha reduz erros de digitação.
  const toggle = h('button', { type: 'button', class: 'icon-btn input-addon', 'aria-label': 'Mostrar senha', 'aria-pressed': 'false' }, icon('eye'));
  toggle.addEventListener('click', () => {
    const show = pass.type === 'password';
    pass.type = show ? 'text' : 'password';
    setChildren(toggle, icon(show ? 'eyeOff' : 'eye'));
    toggle.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
    toggle.setAttribute('aria-pressed', String(show));
    pass.focus();
  });

  const fUser = field({ label: 'Usuário', id: 'login-user', input: user, required: true });
  const fPass = field({ label: 'Senha', id: 'login-pass', input: h('div', { class: 'input-group' }, pass, toggle), control: pass, required: true });

  const feedback = h('div', { 'aria-live': 'assertive' });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block' }, h('span', { class: 'btn-label' }, 'Entrar'));

  const form = h('form', { class: 'login-form', novalidate: true }, fUser, fPass, feedback, submit);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    feedback.replaceChildren();
    fUser.setError(user.value.trim() ? '' : 'Informe o usuário.');
    fPass.setError(pass.value ? '' : 'Informe a senha.');
    if (!user.value.trim()) return user.focus();
    if (!pass.value) return pass.focus();

    submit.disabled = true;
    submit.classList.add('is-loading');
    submit.querySelector('.btn-label').textContent = 'Entrando…';
    try {
      await login(user.value.trim(), pass.value);
      const me = await currentUser();
      setUser({ username: me?.username || user.value.trim() });
      let back = '/';
      try { back = sessionStorage.getItem('ss-return') || '/'; sessionStorage.removeItem('ss-return'); } catch { /* sem storage */ }
      navigate(back === '/login' ? '/' : back);
    } catch (err) {
      setChildren(feedback, alert('error', err.message));
      pass.value = '';
      pass.focus();
    } finally {
      submit.disabled = false;
      submit.classList.remove('is-loading');
      submit.querySelector('.btn-label').textContent = 'Entrar';
    }
  });

  setTimeout(() => user.focus(), 0);

  // Painel institucional (decorativo para leitores de tela: o essencial está no formulário).
  const feature = (iconName, title, text) => h('li', {},
    h('span', { class: 'feat-icon' }, icon(iconName)),
    h('span', {}, h('strong', {}, title), h('span', {}, text)));

  return h('div', { class: 'login-screen' },
    h('aside', { class: 'login-aside', 'aria-label': 'Sobre o ScholarSafe' },
      h('div', {},
        h('p', { class: 'eyebrow' }, 'Acompanhamento de permanência · Educometrika/UFC'),
        h('p', { class: 'login-claim' }, 'Trajetórias estudantis, sinais precoces e apoio orientado por evidências.')),
      h('ul', { class: 'login-features' },
        feature('dashboard', 'Visão do curso', 'Turmas, faixas de risco e quem não voltou no semestre.'),
        feature('contact', 'Lista de contato', 'Quem procurar primeiro, com os motivos de cada alerta.'),
        feature('rewind', 'Retrospectiva', 'Quanto a lista teria acertado nos semestres já fechados.')),
      h('p', { class: 'login-foot' }, 'O alerta indica uma situação de risco no semestre; não é uma decisão sobre o aluno.')),
    h('main', { class: 'login-main', id: 'main' },
      h('div', { class: 'login-card' },
        h('div', { class: 'login-brand' },
          h('img', { src: '/logo-mark.png', alt: 'ScholarSafe', width: '508', height: '163' }),
          h('h1', {}, 'Entrar'),
          h('p', { class: 'muted' }, 'Use o usuário e a senha cadastrados no ScholarSafe.'),
        ),
        form,
        h('p', { class: 'muted small' }, 'Não tem acesso? Solicite uma conta à equipe Educometrika/UFC.'),
      ),
    ),
  );
}
