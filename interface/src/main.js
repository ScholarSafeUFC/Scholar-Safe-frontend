import '@fontsource-variable/manrope';
import './styles.css';
import { api, currentUser, logout, onUnauthorized, ApiError, scenarioLabel } from './api.js';
import { h, icon, alert, loading, button, courseMemory, loadCourses, courseShort, fmtInt } from './ui.js';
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
import * as cmfPage from './pages/cmf.js';
import * as importacoesPage from './pages/importacoes.js';
import * as dadosPage from './pages/dados.js';
import * as ajudaPage from './pages/ajuda.js';

// Menu lateral agrupado pelo uso: acompanhar o curso, investigar com as ferramentas, cuidar dos dados.
const NAV = [
  { group: 'Acompanhamento', items: [
    { path: '/', label: 'Visão do curso', icon: 'dashboard', hint: 'Resumo do semestre: alunos em risco, turmas e padrões' },
    { path: '/lista', label: 'Lista de contato', icon: 'contact', badge: true, hint: 'Quem contatar primeiro neste semestre' },
    { path: '/retrospectiva', label: 'Retrospectiva', icon: 'rewind', hint: 'Quanto a lista acertou nos semestres já fechados' },
  ] },
  { group: 'Ferramentas', items: [
    { path: '/historico', label: 'Histórico de notas', icon: 'history', hint: 'Consultar notas por semestre, disciplina ou aluno' },
    { path: '/simulacao', label: 'Simular aluno', icon: 'simulate', hint: 'Prever notas de um aluno a partir de notas informadas' },
    { path: '/validacao', label: 'Validar modelo', icon: 'validate', hint: 'Comparar a previsão com as notas reais' },
    { path: '/cmf', label: 'Previsão de notas', icon: 'activity', hint: 'Modelo CMF: treinar, prever um aluno e analisar uma turma' },
  ] },
  { group: 'Dados', items: [
    { path: '/importacoes', label: 'Importar dados', icon: 'upload', hint: 'Notas, censo de alunos, ENEM, enquete e matriz curricular' },
    { path: '/dados', label: 'Tabelas (ETL)', icon: 'table', hint: 'Tabelas geradas pela importação, para conferência' },
    { path: '/modelos', label: 'Modelos', icon: 'model', hint: 'Cadastro dos modelos e hiperparâmetros' },
  ] },
];
const groupOf = (path) => NAV.find((g) => g.items.some((it) => it.path === path))?.group || '';

// scope: 'semester' = precisa do curso e das trajetórias; 'course' = precisa do curso.
const ROUTES = [
  { pattern: /^\/$/, page: visaoPage, title: 'Visão do curso', scope: 'semester' },
  { pattern: /^\/lista$/, page: listaPage, title: 'Lista de contato', scope: 'semester' },
  { pattern: /^\/retrospectiva$/, page: retroPage, title: 'Retrospectiva', scope: 'semester' },
  { pattern: /^\/historico$/, page: historicoPage, title: 'Histórico de notas', scope: 'course' },
  { pattern: /^\/simulacao$/, page: simulacaoPage, title: 'Simular aluno', scope: 'course' },
  { pattern: /^\/validacao$/, page: validacaoPage, title: 'Validar modelo' },
  { pattern: /^\/cmf$/, page: cmfPage, title: 'Previsão de notas (CMF)', scope: 'course' },
  { pattern: /^\/modelos$/, page: modelosPage, title: 'Modelos preditivos' },
  { pattern: /^\/modelos\/novo$/, page: modeloFormPage, title: 'Novo modelo', nav: '/modelos' },
  { pattern: /^\/modelos\/(\d+)$/, page: modeloFormPage, title: 'Editar modelo', nav: '/modelos', params: ['id'] },
  { pattern: /^\/importacoes$/, page: importacoesPage, title: 'Importar dados' },
  { pattern: /^\/dados$/, page: dadosPage, title: 'Tabelas (ETL)' },
  { pattern: /^\/ajuda$/, page: ajudaPage, title: 'Ajuda e glossário' },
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

  themeBtn.classList.add('bordered', 'theme-btn');

  // Seletores globais (valem para todas as telas): rótulo e select na mesma pílula.
  const courseSel = h('select', { id: 'hdr-course' });
  const semSel = h('select', { id: 'hdr-sem' });
  courseSel.addEventListener('change', () => { courseMemory.set(courseSel.value); semesterMemory.set(''); route(); });
  semSel.addEventListener('change', () => { semesterMemory.set(semSel.value); route(); });
  const courseCtl = h('div', { class: 'picker' }, h('label', { for: 'hdr-course' }, 'Curso'), courseSel);
  const semCtl = h('div', { class: 'picker' }, h('label', { for: 'hdr-sem' }, 'Semestre'), semSel);
  const scoreSel = h('select', { id: 'hdr-score', title: 'Como o escore de risco é calculado' });
  scoreSel.addEventListener('change', () => { scoreMemory.set(scoreSel.value); route(); });
  const scoreCtl = h('div', { class: 'picker' }, h('label', { for: 'hdr-score' }, 'Escore'), scoreSel);

  // ---- Sidebar
  const badge = h('span', { class: 'sb-badge', hidden: true });
  const nav = h('nav', { class: 'sb-nav', 'aria-label': 'Principal' },
    NAV.map((g, gi) => h('div', { class: 'sb-group' },
      h('p', { class: 'sb-group-title', id: `sb-g${gi}` }, g.group),
      h('ul', { 'aria-labelledby': `sb-g${gi}` }, g.items.map((it) => h('li', {},
        h('a', { href: `#${it.path}`, class: 'sb-link', title: it.hint, dataset: { path: it.path } },
          icon(it.icon), h('span', {}, it.label), it.badge && badge)))))));

  const avatar = h('span', { class: 'avatar', 'aria-hidden': 'true' });
  const userName = h('strong', {});
  const logoutBtn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Sair', title: 'Sair', onClick: doLogout }, icon('logout'));
  const closeBtn = h('button', { type: 'button', class: 'icon-btn sb-close', 'aria-label': 'Fechar menu', onClick: () => setMenu(false, true) }, icon('close'));

  const sidebar = h('aside', { id: 'sidebar', class: 'sidebar', 'aria-label': 'Menu' },
    h('div', { class: 'sb-top' },
      h('a', { href: '#/', class: 'sb-brand', 'aria-label': 'ScholarSafe: visão do curso' },
        h('img', { src: '/logo-mark.png', alt: '', width: '508', height: '163' })),
      closeBtn),
    nav,
    h('div', { class: 'sb-footer' },
      h('a', { href: '#/ajuda', class: 'sb-link sb-help', dataset: { path: '/ajuda' }, 'aria-keyshortcuts': 'Shift+?' },
        icon('help'), h('span', {}, 'Ajuda e glossário'), h('kbd', { 'aria-hidden': 'true' }, '?')),
      h('div', { class: 'user-card' }, avatar,
        h('div', {}, userName, h('small', {}, 'Educometrika/UFC')),
        logoutBtn)));
  const scrim = h('button', { type: 'button', class: 'sb-scrim', hidden: true, tabindex: '-1', 'aria-hidden': 'true', onClick: () => setMenu(false, true) });

  // ---- Topbar
  const menuBtn = h('button', { type: 'button', class: 'icon-btn menu-btn', 'aria-label': 'Abrir menu', 'aria-controls': 'sidebar', 'aria-expanded': 'false', onClick: () => setMenu(true) }, icon('menu'));
  const title = h('p', { class: 'tb-title' });
  const sub = h('p', { class: 'tb-sub' });
  const topbar = h('header', { class: 'topbar' },
    h('div', { class: 'tb-id' }, menuBtn, h('div', { class: 'min-w-0' }, title, sub)),
    h('div', { class: 'tb-actions' }, courseCtl, semCtl, scoreCtl),
    themeBtn);

  // Faixa de contexto: semestre em análise, base de dados e escore em uso.
  const briefing = h('div', { class: 'briefing', hidden: true });

  const main = h('main', { id: 'main', class: 'content', tabindex: '-1' });

  // A altura da topbar varia (quebra de linha em telas médias): o painel fixo do aluno usa esse valor.
  const ro = new ResizeObserver(() => {
    document.documentElement.style.setProperty('--topbar-h', `${Math.round(topbar.getBoundingClientRect().height)}px`);
  });
  ro.observe(topbar);

  shell = {
    root: h('div', { class: 'app-shell' }, sidebar, scrim, h('div', { class: 'main-col' }, topbar, briefing, main)),
    main, sidebar, scrim, menuBtn, nav, userName, avatar, title, sub, briefing, badge,
    courseSel, semSel, courseCtl, semCtl, scoreSel, scoreCtl, updateThemeButton,
    dispose: () => ro.disconnect(),
  };
  return shell;
}

// ---------------------------------------------------------------- Menu (gaveta em telas estreitas)

function setMenu(open, restoreFocus = false) {
  if (!shell) return;
  shell.sidebar.classList.toggle('open', open);
  shell.scrim.hidden = !open;
  shell.menuBtn.setAttribute('aria-expanded', String(open));
  document.body.classList.toggle('menu-open', open);
  if (open) {
    (shell.nav.querySelector('.sb-link.active') || shell.nav.querySelector('.sb-link'))?.focus();
  } else if (restoreFocus) {
    shell.menuBtn.focus();
  }
}
// Atalhos (usuários frequentes e desenvolvedores): "?" abre a ajuda, "/" vai para a busca
// da tela. Não disparam enquanto se digita num campo nem com Ctrl/Alt/Meta.
const typing = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && shell?.sidebar.classList.contains('open')) { setMenu(false, true); return; }
  if (!shell || e.ctrlKey || e.altKey || e.metaKey || typing(e.target) || document.querySelector('dialog[open]')) return;
  if (e.key === '?') { e.preventDefault(); navigate('/ajuda'); return; }
  if (e.key === '/') {
    const search = shell.main.querySelector('[data-shortcut="search"]');
    if (search) { e.preventDefault(); search.focus(); search.select?.(); }
  }
});
// Ao voltar para tela larga, a gaveta não pode ficar "aberta" escondendo o scroll da página.
matchMedia('(min-width: 1024px)').addEventListener('change', (e) => { if (e.matches) setMenu(false); });

const initials = (name) => (name || '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/)
  .map((p) => p[0]).join('').slice(0, 2).toUpperCase() || '?';

/** Faixa de contexto das abas de acompanhamento (atualizada também quando o CMF avança). */
function renderBriefing(entry, sem, method) {
  const m = entry.model;
  const isCurrent = sem === m.lastSem;
  const c = entry.cmf;
  const scoreText = method === 'cmf'
    ? `Escore: histórico + CMF (modelo nº ${entry.cmfConfig.modelId}, ${scenarioLabel(entry.cmfConfig.scenario)})`
    : 'Escore: histórico do curso';
  const cmfChip = m.hasCmf || c.status === 'ready' ? null
    : c.status === 'running' || c.status === 'idle'
      ? h('span', { class: 'status-chip busy' }, c.total ? `CMF calculando ${c.done}/${c.total}` : 'CMF calculando…')
      : c.status === 'error' ? h('a', { class: 'status-chip', href: '#/cmf', title: c.detail }, 'CMF falhou: ver configuração')
        : null;
  shell.briefing.replaceChildren(
    h('span', { class: 'brief-main' },
      h('span', { class: `live-dot${isCurrent ? '' : ' closed'}`, 'aria-hidden': 'true' }),
      'Semestre em análise ', h('strong', {}, sem),
      isCurrent ? ' (atual)' : ' (fechado: desfecho conhecido)',
      ` · ${fmtInt(m.students.length)} alunos com notas · dados de ${m.semesters[0]} a ${m.lastSem} · aprovou = nota ≥ 5`),
    h('span', { class: 'brief-side' }, h('span', { class: 'status-chip' }, scoreText), cmfChip));
  shell.briefing.hidden = false;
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
let currentSem = '';
cmfEvents.addEventListener('change', (e) => {
  if (!shell || !currentEntry || e.detail.courseId !== currentEntry.courseId) return;
  const wantCmf = scoreMemory.get() === 'cmf';
  const method = wantCmf && currentEntry.model.hasCmf ? 'cmf' : 'base';
  fillScoreSelect(currentEntry, method);
  if (e.detail.cmf.status === 'ready' && (wantCmf || currentPath() === '/retrospectiva')) route();
  else {
    if (currentSem) renderBriefing(currentEntry, currentSem, method);
    document.dispatchEvent(new CustomEvent('cmfprogress', { detail: e.detail }));
  }
});

function setActiveTab(path) {
  document.querySelectorAll('.sb-link[data-path]').forEach((a) => {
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
    shell?.dispose();
    shell = null;
    document.body.classList.remove('menu-open');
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

  if (!shell || !app.contains(shell.root)) {
    shell?.dispose();
    app.replaceChildren(renderShell().root);
  }
  shell.userName.textContent = user.username || 'Usuário';
  shell.avatar.textContent = initials(user.username);
  setMenu(false); // navegar pela gaveta a fecha; o foco vai para o título da nova tela

  const match = ROUTES.map((r) => ({ r, m: path.match(r.pattern) })).find((x) => x.m);
  if (!match) {
    setActiveTab('');
    shell.title.textContent = 'Página não encontrada';
    shell.sub.textContent = 'ScholarSafe · Educometrika/UFC';
    shell.briefing.hidden = true;
    [shell.courseCtl, shell.semCtl, shell.scoreCtl].forEach((c) => { c.hidden = true; });
    document.title = 'Página não encontrada · ScholarSafe';
    shell.main.replaceChildren(h('div', { class: 'page' },
      h('h1', { class: 'sr-only', tabindex: '-1' }, 'Página não encontrada'),
      alert('warning', 'Página não encontrada', h('a', { href: '#/' }, 'Voltar à visão do curso'))));
    shell.main.querySelector('h1').focus({ preventScroll: true });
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
  shell.briefing.hidden = true;
  currentEntry = null;
  currentSem = '';
  // Título visível na topbar; o <h1> de cada tela fica para leitores de tela.
  shell.title.textContent = r.title;
  shell.sub.textContent = course && r.scope
    ? `${courseShort(course)} · curso ${course.code}`
    : `${groupOf(r.nav || path) || 'ScholarSafe'} · Educometrika/UFC`;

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
      shell.badge.replaceChildren(String(a.alertCount), h('span', { class: 'sr-only' }, ' alunos na faixa de risco alto'));
      shell.badge.hidden = !a.alertCount;
      shell.sub.textContent = `${courseShort(course)} · curso ${course.code} · semestre ${sem}`;
      currentSem = sem;
      renderBriefing(data, sem, method);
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
