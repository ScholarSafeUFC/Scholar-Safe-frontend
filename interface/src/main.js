import './styles.css';
import { api, currentUser, logout, onUnauthorized, ApiError } from './api.js';
import { h, icon, alert, loading, button, courseMemory, loadCourses, courseShort } from './ui.js';
import { loadCourseData, semesterMemory, scoreMemory, cmfEvents } from './course-data.js';

import * as loginPage from './pages/login.js';
import * as visaoPage from './pages/visao.js';
import * as listaPage from './pages/lista.js';
import * as retroPage from './pages/retrospectiva.js';
import * as modelosPage from './pages/modelos.js';
import * as modeloFormPage from './pages/modelo-form.js';
import * as historicoPage from './pages/historico.js';
import * as simulacaoPage from './pages/simulacao.js';
import * as validacaoPage from './pages/validacao.js';
import * as importacoesPage from './pages/importacoes.js';
import * as dadosPage from './pages/dados.js';

// Abas agrupadas pelo uso: acompanhar o curso, investigar com as ferramentas, cuidar dos dados.
const TABS = [
  { group: 'Acompanhamento', items: [
    { path: '/', label: 'Visão do curso' },
    { path: '/lista', label: 'Lista de contato', badge: true },
    { path: '/retrospectiva', label: 'Retrospectiva' },
  ] },
  { group: 'Ferramentas', items: [
    { path: '/historico', label: 'Histórico de notas' },
    { path: '/simulacao', label: 'Simular aluno' },
    { path: '/validacao', label: 'Validar modelo' },
  ] },
  { group: 'Dados', end: true, items: [
    { path: '/importacoes', label: 'Importar', icon: 'upload' },
    { path: '/dados', label: 'Tabelas', icon: 'table' },
    { path: '/modelos', label: 'Modelos', icon: 'model' },
  ] },
];

// scope: 'semester' = precisa do curso e das trajetórias; 'course' = precisa do curso.
const ROUTES = [
  { pattern: /^\/$/, page: visaoPage, title: 'Visão do curso', scope: 'semester' },
  { pattern: /^\/lista$/, page: listaPage, title: 'Lista de contato', scope: 'semester' },
  { pattern: /^\/retrospectiva$/, page: retroPage, title: 'Retrospectiva', scope: 'semester' },
  { pattern: /^\/historico$/, page: historicoPage, title: 'Histórico de notas', scope: 'course' },
  { pattern: /^\/simulacao$/, page: simulacaoPage, title: 'Simular aluno', scope: 'course' },
  { pattern: /^\/validacao$/, page: validacaoPage, title: 'Validar modelo' },
  { pattern: /^\/modelos$/, page: modelosPage, title: 'Modelos' },
  { pattern: /^\/modelos\/novo$/, page: modeloFormPage, title: 'Novo modelo', nav: '/modelos' },
  { pattern: /^\/modelos\/(\d+)$/, page: modeloFormPage, title: 'Editar modelo', nav: '/modelos', params: ['id'] },
  { pattern: /^\/importacoes$/, page: importacoesPage, title: 'Importar histórico' },
  { pattern: /^\/dados$/, page: dadosPage, title: 'Tabelas (ETL)' },
];

const app = document.getElementById('app');
const state = { user: undefined, cleanup: null, seq: 0 };

const hashParts = () => {
  const [p, q] = location.hash.replace(/^#/, '').split('?');
  return { path: p || '/', query: Object.fromEntries(new URLSearchParams(q || '')) };
};
const currentPath = () => hashParts().path;
export const navigate = (path) => { location.hash = `#${path}`; };


// ---------------------------------------------------------------- Tema

function getTheme() {
  const set = document.documentElement.dataset.theme;
  if (set) return set;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function toggleTheme() {
  const next = getTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('ss-theme', next); } catch { /* sem storage */ }
  document.dispatchEvent(new Event('themechange'));
  shell?.updateThemeButton();
}

// ---------------------------------------------------------------- Layout

let shell = null;
function renderShell() {
  const themeBtn = h('button', { class: 'icon-btn', type: 'button', onClick: toggleTheme });
  const updateThemeButton = () => {
    const dark = getTheme() === 'dark';
    themeBtn.replaceChildren(icon(dark ? 'sun' : 'moon'));
    themeBtn.setAttribute('aria-label', dark ? 'Usar tema claro' : 'Usar tema escuro');
    themeBtn.title = themeBtn.getAttribute('aria-label');
  };
  updateThemeButton();

  const courseSel = h('select', { id: 'hdr-course', class: 'select-sm' });
  const semSel = h('select', { id: 'hdr-sem', class: 'select-sm' });
  courseSel.addEventListener('change', () => { courseMemory.set(courseSel.value); semesterMemory.set(''); route(); });
  semSel.addEventListener('change', () => { semesterMemory.set(semSel.value); route(); });
  const courseCtl = h('div', { class: 'hdr-ctl' }, h('label', { for: 'hdr-course' }, 'Curso'), courseSel);
  const semCtl = h('div', { class: 'hdr-ctl' }, h('label', { for: 'hdr-sem' }, 'Semestre fechado'), semSel);
  const scoreSel = h('select', { id: 'hdr-score', class: 'select-sm', title: 'Como o escore de risco é calculado' });
  scoreSel.addEventListener('change', () => { scoreMemory.set(scoreSel.value); route(); });
  const scoreCtl = h('div', { class: 'hdr-ctl' }, h('label', { for: 'hdr-score' }, 'Escore'), scoreSel);

  const userName = h('span', { class: 'user-name' });
  const logoutBtn = button('Sair', { variant: 'ghost', size: 'sm', iconName: 'logout', onClick: doLogout });

  const title = h('p', { class: 'hdr-title' });
  const meta = h('p', { class: 'hdr-meta' });
  const badge = h('span', { class: 'tab-badge', hidden: true });

  const tabs = h('nav', { class: 'tabs', 'aria-label': 'Principal' },
    TABS.map((g) => h('div', { class: `tab-group${g.end ? ' tab-group-end' : ''}` },
      h('span', { class: 'tab-group-title' }, g.group),
      h('ul', {}, g.items.map((it) => h('li', {},
        h('a', { href: `#${it.path}`, class: 'tab', dataset: { path: it.path } },
          it.icon && icon(it.icon), h('span', {}, it.label), it.badge && badge)))))));

  const header = h('header', { class: 'app-header' },
    h('div', { class: 'hdr-top' },
      h('div', { class: 'hdr-id' },
        h('a', { href: '#/', class: 'hdr-logo', 'aria-label': 'ScholarSafe: visão do curso' }, h('img', { src: '/logo.jpg', alt: '', width: '48', height: '26' })),
        h('div', { class: 'min-w-0' },
          h('p', { class: 'eyebrow' }, 'Acompanhamento de permanência · ScholarSafe'),
          title, meta)),
      h('div', { class: 'hdr-controls' }, courseCtl, semCtl, scoreCtl,
        h('div', { class: 'hdr-user' }, themeBtn, userName, logoutBtn))),
    tabs);

  const main = h('main', { id: 'main', class: 'content', tabindex: '-1' });
  shell = {
    root: h('div', { class: 'layout' }, header, main),
    main, userName, title, meta, badge, courseSel, semSel, courseCtl, semCtl, scoreSel, scoreCtl, updateThemeButton,
  };
  return shell;
}

/** Opções do seletor de escore; "Histórico + CMF" só fica disponível com as previsões prontas. */
function fillScoreSelect(entry, method) {
  const c = entry.cmf;
  const status = {
    ready: '',
    running: c.total ? ` (calculando ${c.done}/${c.total})` : ' (calculando…)',
    idle: ' (calculando…)',
    error: ' (falhou)',
    missing: ' (indisponível)',
  }[c.status] ?? '';
  const sel = shell.scoreSel;
  sel.replaceChildren(
    h('option', { value: 'base' }, 'Histórico do curso'),
    h('option', { value: 'cmf', disabled: c.status !== 'ready' }, `Histórico + CMF${status}`));
  sel.value = method;
}

// O CMF termina em segundo plano: atualiza o seletor e, se o escore com CMF já estava
// escolhido (ou na Retrospectiva, que compara os escores), redesenha a tela.
let currentEntry = null;
cmfEvents.addEventListener('change', (e) => {
  if (!shell || !currentEntry || e.detail.courseId !== currentEntry.courseId) return;
  const wantCmf = scoreMemory.get() === 'cmf';
  fillScoreSelect(currentEntry, wantCmf && currentEntry.model.hasCmf ? 'cmf' : 'base');
  if (e.detail.cmf.status === 'ready' && (wantCmf || currentPath() === '/retrospectiva')) route();
  else document.dispatchEvent(new CustomEvent('cmfprogress', { detail: e.detail }));
});

function setActiveTab(path) {
  document.querySelectorAll('.tab[data-path]').forEach((a) => {
    const active = a.dataset.path === path;
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
}

function fillSelect(sel, options, value) {
  sel.replaceChildren(...options.map((o) => h('option', { value: o.value }, o.label)));
  sel.value = value;
}

// ---------------------------------------------------------------- Sessão

async function ensureSession() {
  if (state.user !== undefined) return state.user;
  try {
    const u = await currentUser();
    if (u && !u.username) {
      try { u.username = sessionStorage.getItem('ss-user'); } catch { /* sem storage */ }
    }
    state.user = u;
  } catch (err) {
    state.user = undefined;
    throw err;
  }
  return state.user;
}

export function setUser(user) {
  state.user = user;
  try { sessionStorage.setItem('ss-user', user?.username || ''); } catch { /* sem storage */ }
}

async function doLogout() {
  await logout();
  setUser(null);
  navigate('/login');
}

onUnauthorized.addEventListener('unauthorized', () => {
  if (currentPath() === '/login') return;
  state.user = null;
  try { sessionStorage.setItem('ss-return', currentPath()); } catch { /* sem storage */ }
  navigate('/login');
});

// ---------------------------------------------------------------- Roteamento

async function route() {
  const seq = ++state.seq;
  const { path, query } = hashParts();
  if (state.cleanup) { try { state.cleanup(); } catch { /* ignora */ } state.cleanup = null; }

  if (path === '/login') {
    shell = null;
    document.title = 'Entrar · ScholarSafe';
    app.replaceChildren(await loginPage.render({ navigate, setUser }));
    return;
  }

  let user;
  try {
    user = await ensureSession();
  } catch (err) {
    app.replaceChildren(h('div', { class: 'center-screen' },
      alert('error', 'Servidor indisponível', [
        h('p', {}, err instanceof ApiError ? err.message : 'Erro inesperado.'),
        button('Tentar novamente', { onClick: () => route() }),
      ])));
    return;
  }
  if (!user) {
    try { sessionStorage.setItem('ss-return', path); } catch { /* sem storage */ }
    navigate('/login');
    return;
  }

  if (!shell || !app.contains(shell.root)) app.replaceChildren(renderShell().root);
  shell.userName.textContent = user.username || '';

  const match = ROUTES.map((r) => ({ r, m: path.match(r.pattern) })).find((x) => x.m);
  if (!match) {
    shell.main.replaceChildren(alert('warning', 'Página não encontrada', h('a', { href: '#/' }, 'Voltar à visão do curso')));
    return;
  }
  const { r, m } = match;
  const params = {};
  (r.params || []).forEach((p, i) => { params[p] = m[i + 1]; });

  setActiveTab(r.nav || path);
  document.title = `${r.title} · ScholarSafe`;
  shell.main.replaceChildren(loading());

  // Curso global: lembrado entre telas; com um curso só, ele já vem escolhido.
  let courses = [];
  try { courses = await loadCourses(api.courses); } catch { /* a tela mostra o erro se precisar */ }
  let courseId = courseMemory.get();
  if (!courses.some((c) => String(c.id) === courseId)) courseId = courses[0] ? String(courses[0].id) : '';
  if (courseId) courseMemory.set(courseId);
  const course = courses.find((c) => String(c.id) === courseId) || null;

  fillSelect(shell.courseSel, courses.map((c) => ({ value: c.id, label: `${c.code} · ${courseShort(c)}` })), courseId);
  shell.courseCtl.hidden = !r.scope || courses.length === 0;
  shell.semCtl.hidden = true;
  shell.scoreCtl.hidden = true;
  shell.badge.hidden = true;
  currentEntry = null;
  shell.title.replaceChildren(r.scope && course
    ? h('span', {}, h('span', { class: 'hdr-course' }, courseShort(course)), h('span', { class: 'hdr-sub' }, ` · ${r.title.toLowerCase()}`))
    : h('span', { class: 'hdr-course' }, r.title));
  shell.meta.textContent = course && r.scope ? `curso ${course.code} · ${course.name}` : 'ScholarSafe · Educometrika/UFC';

  // Abas de acompanhamento: carregam as trajetórias e definem o semestre.
  let data = null; let dataError = null; let sem = ''; let method = 'base';
  if (r.scope === 'semester' && course) {
    try {
      data = await loadCourseData(course.id);
    } catch (err) {
      dataError = err;
    }
    if (seq !== state.seq) return;
    if (data) {
      const sems = data.model.semesters;
      sem = semesterMemory.get();
      if (!sems.includes(sem)) sem = data.model.lastSem;
      fillSelect(shell.semSel, [...sems].reverse().map((s) => ({ value: s, label: s === data.model.lastSem ? `${s} (atual)` : s })), sem);
      shell.semCtl.hidden = false;
      method = scoreMemory.get() === 'cmf' && data.model.hasCmf ? 'cmf' : 'base';
      currentEntry = data;
      fillScoreSelect(data, method);
      shell.scoreCtl.hidden = false;
      const a = data.analysis(sem, method);
      shell.badge.textContent = String(a.alertCount);
      shell.badge.hidden = !a.alertCount;
      shell.badge.setAttribute('aria-label', `${a.alertCount} alunos na faixa de risco alto`);
      shell.title.replaceChildren(h('span', { class: 'hdr-course' }, courseShort(course)), h('span', { class: 'hdr-sub' }, ` · semestre ${sem}`));
      const m = data.model;
      shell.meta.textContent = `curso ${course.code} · ${m.students.length} alunos com notas · ${m.semesters[0]} a ${m.lastSem} · aprovou = nota ≥ 5 · escore: ${method === 'cmf' ? 'taxas históricas do curso + previsão do CMF' : 'taxas históricas do próprio curso'}`;
    }
  }

  const ctx = {
    params, query, navigate, user, courses, course, data, dataError, sem, method,
    onCleanup: (fn) => { state.cleanup = fn; },
  };
  try {
    const view = await r.page.render(ctx);
    if (seq !== state.seq) return; // usuário já navegou para outra tela
    shell.main.replaceChildren(view);
  } catch (err) {
    console.error(err);
    if (seq !== state.seq) return;
    shell.main.replaceChildren(alert('error', 'Não foi possível carregar esta tela', err.message));
  }
  // Leva o foco ao título da tela: leitores de tela anunciam a troca.
  const t = shell.main.querySelector('h1');
  (t || shell.main).focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => shell?.updateThemeButton());
route();
