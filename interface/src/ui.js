// Componentes de interface reutilizáveis.
// Todo texto vindo da API entra por textContent (função h), nunca por innerHTML.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v; // uso restrito a SVGs estáticos deste arquivo
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  append(el, children);
  return el;
}

/** replaceChildren que ignora null/false (como h): evita o texto "null" na tela. */
export function setChildren(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

// ---------------------------------------------------------------- Ícones (SVG estático)

const PATHS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
  model: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/>',
  history: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  simulate: '<path d="M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"/>',
  validate: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  error: '<circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M17.9 17.9A10.4 10.4 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.1-5.9M9.9 4.2A9.1 9.1 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2M1 1l22 22"/>',
  chevronL: '<path d="M15 18l-6-6 6-6"/>',
  chevronR: '<path d="M9 18l6-6-6-6"/>',
  arrowR: '<path d="M5 12h14M12 5l7 7-7 7"/>',
  // Navegação e indicadores (traço no estilo Lucide)
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  userMinus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 11h-6"/>',
  contact: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/>',
  rewind: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
  graduation: '<path d="M22 10 12 5 2 10l10 5 10-5Z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/><path d="M22 10v6"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
};

export function icon(name, cls = '') {
  const span = document.createElement('span');
  span.className = `icon ${cls}`;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name] || ''}</svg>`;
  return span;
}

// ---------------------------------------------------------------- Layout

/**
 * Cabeçalho da tela. O título visível fica na barra superior (main.js); aqui o <h1> é
 * só para leitores de tela (recebe o foco a cada troca de tela) e a descrição abre a página.
 */
export function pageHeader(title, subtitle, actions = []) {
  return h('header', { class: 'page-header' },
    h('div', {},
      h('h1', { tabindex: '-1', id: 'page-title', class: 'sr-only' }, title),
      subtitle && h('p', { class: 'muted' }, subtitle),
    ),
    actions.length ? h('div', { class: 'page-actions' }, actions) : null,
  );
}

export function card(title, body, { description, actions, id, cls = '', eyebrow } = {}) {
  const headingId = id ? `${id}-title` : undefined;
  return h('section', { class: `card ${cls}`, id, 'aria-labelledby': headingId },
    (title || actions) && h('div', { class: 'card-head' },
      h('div', {},
        eyebrow && h('p', { class: 'eyebrow' }, eyebrow),
        title && h('h2', { id: headingId }, title),
        description && h('p', { class: 'muted small' }, description),
      ),
      actions && h('div', { class: 'card-actions' }, actions),
    ),
    body,
  );
}

export function button(label, { variant = 'primary', iconName, type = 'button', onClick, size, ...rest } = {}) {
  return h('button', { class: `btn btn-${variant}${size ? ` btn-${size}` : ''}`, type, onClick, ...rest },
    iconName && icon(iconName), h('span', { class: 'btn-label' }, label));
}

export function linkButton(label, href, { variant = 'secondary', iconName } = {}) {
  return h('a', { class: `btn btn-${variant}`, href }, iconName && icon(iconName), h('span', {}, label));
}

/** Mensagem contextual (info | success | warning | error). */
export function alert(kind, title, body) {
  const icons = { info: 'info', success: 'check', warning: 'alert', error: 'error' };
  return h('div', { class: `alert alert-${kind}`, role: kind === 'error' ? 'alert' : 'status' },
    icon(icons[kind]),
    h('div', {}, title && h('strong', {}, title), body && h('div', { class: 'alert-body' }, body)),
  );
}

/**
 * Detalhes para a equipe técnica (rotas, nomes de arquivo, hiperparâmetros): ficam
 * recolhidos para que o gestor leia primeiro a mensagem em linguagem simples.
 */
export function techDetails(...children) {
  return h('details', { class: 'tech-details' },
    h('summary', {}, 'Detalhes técnicos'), h('div', { class: 'tech-body' }, children));
}

export function emptyState(title, text, action) {
  return h('div', { class: 'empty' },
    h('p', { class: 'empty-title' }, title),
    text && h('p', { class: 'muted' }, text),
    action,
  );
}

export function loading(text = 'Carregando…') {
  return h('div', { class: 'loading', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), text);
}

export function skeletonRows(n = 3) {
  return h('div', { class: 'skeleton-list', 'aria-hidden': 'true' },
    Array.from({ length: n }, () => h('div', { class: 'skeleton' })));
}

/** Campo de formulário com rótulo, ajuda e mensagem de erro associados por aria. */
export function field({ label, id, input, control = input, hint, required, error }) {
  control.id = id;
  const describedBy = [];
  const hintEl = hint ? h('p', { class: 'hint', id: `${id}-hint` }, hint) : null;
  if (hintEl) describedBy.push(hintEl.id);
  const errEl = h('p', { class: 'field-error', id: `${id}-error`, hidden: !error }, error || '');
  describedBy.push(errEl.id);
  control.setAttribute('aria-describedby', describedBy.join(' '));
  if (required) control.required = true;
  const wrap = h('div', { class: 'field' },
    h('label', { for: id }, label, required ? h('span', { class: 'req', 'aria-hidden': 'true' }, ' *') : null),
    input, hintEl, errEl);
  wrap.setError = (msg) => {
    errEl.textContent = msg || '';
    errEl.hidden = !msg;
    control.setAttribute('aria-invalid', msg ? 'true' : 'false');
  };
  return wrap;
}

export function select(options, { placeholder, value } = {}) {
  const s = h('select', {});
  if (placeholder !== undefined) s.append(h('option', { value: '' }, placeholder));
  options.forEach((o) => s.append(h('option', { value: o.value }, o.label)));
  if (value !== undefined) s.value = value;
  return s;
}

// ---------------------------------------------------------------- Feedback

export function toast(message, kind = 'success', timeout = 5000) {
  const host = document.getElementById('toasts');
  const close = h('button', { class: 'toast-close', type: 'button', 'aria-label': 'Fechar aviso' }, icon('close'));
  const el = h('div', { class: `toast toast-${kind}` }, icon(kind === 'error' ? 'error' : kind === 'warning' ? 'alert' : 'check'), h('span', {}, message), close);
  const remove = () => el.remove();
  close.addEventListener('click', remove);
  host.append(el);
  if (timeout) setTimeout(remove, kind === 'error' ? timeout * 2 : timeout);
}

/**
 * Diálogo de confirmação acessível (<dialog> nativo: foco preso, Esc fecha).
 * Ações destrutivas: o foco inicial fica em "Cancelar" e, se requireText for passado,
 * o usuário precisa digitá-lo para liberar a confirmação.
 */
export function confirmDialog({ title, message, confirmLabel = 'Confirmar', danger = false, requireText }) {
  return new Promise((resolve) => {
    const cancel = button('Cancelar', { variant: 'secondary', value: 'cancel' });
    const ok = button(confirmLabel, { variant: danger ? 'danger' : 'primary', value: 'ok' });
    let typed;
    if (requireText) {
      typed = h('input', { type: 'text', autocomplete: 'off', id: 'confirm-typed' });
      ok.disabled = true;
      typed.addEventListener('input', () => { ok.disabled = typed.value.trim() !== requireText; });
    }
    const dlg = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title', 'aria-describedby': 'dlg-msg' },
      h('h2', { id: 'dlg-title' }, title),
      h('div', { id: 'dlg-msg', class: 'dialog-body' }, message),
      requireText && h('div', { class: 'field' },
        h('label', { for: 'confirm-typed' }, 'Para confirmar, digite ', h('strong', {}, requireText)), typed),
      h('div', { class: 'dialog-actions' }, cancel, ok),
    );
    const done = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    cancel.addEventListener('click', () => done(false));
    ok.addEventListener('click', () => done(true));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(false); });
    document.body.append(dlg);
    dlg.showModal();
    (typed || cancel).focus();
  });
}

/**
 * Executa uma tarefa longa (o backend treina o modelo a cada predição) mostrando
 * tempo decorrido e permitindo cancelar. Retorna o resultado ou undefined se cancelada.
 */
export async function runLongTask(container, { label, hint }, task) {
  const controller = new AbortController();
  const elapsed = h('span', { class: 'elapsed' }, '0 s');
  const cancel = button('Cancelar', { variant: 'ghost', size: 'sm', onClick: () => controller.abort() });
  const box = h('div', { class: 'progress-box', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'progress-row' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }),
      h('strong', {}, label), elapsed, cancel),
    h('div', { class: 'progress-bar indeterminate', 'aria-hidden': 'true' }, h('span', {})),
    hint && h('p', { class: 'muted small' }, hint),
  );
  container.replaceChildren(box);
  const start = Date.now();
  const timer = setInterval(() => { elapsed.textContent = `${Math.round((Date.now() - start) / 1000)} s`; }, 1000);
  try {
    return await task(controller.signal);
  } catch (err) {
    if (err.name === 'AbortError') {
      container.replaceChildren(alert('info', 'Operação cancelada.'));
      return undefined;
    }
    throw err;
  } finally {
    clearInterval(timer);
    box.remove();
  }
}

/** Área de arrastar e soltar arquivos, acessível por teclado (é um <label> do input). */
export function dropzone({ id, accept, multiple = false, onFiles, title, subtitle }) {
  const input = h('input', { type: 'file', id, class: 'sr-only', accept: accept.join(','), multiple });
  const zone = h('label', { class: 'dropzone', for: id },
    icon('upload', 'icon-lg'),
    h('span', { class: 'dz-title' }, title),
    h('span', { class: 'muted small' }, subtitle),
    h('span', { class: 'muted small' }, `Formatos: ${accept.join(', ')}`),
  );
  const accepts = (f) => accept.some((ext) => f.name.toLowerCase().endsWith(ext));
  const handle = (list) => {
    const files = [...list];
    const ok = files.filter(accepts);
    const rejected = files.filter((f) => !accepts(f));
    if (rejected.length) toast(`Formato não aceito: ${rejected.map((f) => f.name).join(', ')}`, 'error');
    if (ok.length) onFiles(multiple ? ok : ok.slice(0, 1));
  };
  input.addEventListener('change', () => { handle(input.files); input.value = ''; });
  ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('dragging'); }));
  ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('dragging'); }));
  zone.addEventListener('drop', (e) => handle(e.dataTransfer.files));
  return h('div', {}, input, zone);
}

// ---------------------------------------------------------------- Formatação

const nf2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
export const fmtGrade = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? '—' : nf2.format(Number(v)));
export const fmtInt = (v) => new Intl.NumberFormat('pt-BR').format(v);
export const fmtPct = (v, d = 1) => new Intl.NumberFormat('pt-BR', { style: 'percent', minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
export const fmtDate = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};
export const fmtBytes = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`);

// Faixas de leitura de nota (regra da UFC: aprovação direta com média >= 7; >= 4 vai à AF).
export const GRADE_OK = 7;
export const GRADE_FINAL = 4;

export function gradeBadge(v) {
  const n = Number(v);
  const [cls, label] = n >= GRADE_OK ? ['good', 'Aprovação'] : n >= GRADE_FINAL ? ['warn', 'Avaliação final'] : ['bad', 'Reprovação'];
  return h('span', { class: `grade grade-${cls}`, title: label },
    h('span', { class: 'grade-dot', 'aria-hidden': 'true' }), fmtGrade(v), h('span', { class: 'sr-only' }, ` (${label})`));
}

// ---------------------------------------------------------------- Estado compartilhado

/** Curso escolhido por último: as telas de histórico e simulação já abrem nele. */
export const courseMemory = {
  get: () => { try { return sessionStorage.getItem('ss-course') || ''; } catch { return ''; } },
  set: (id) => { try { sessionStorage.setItem('ss-course', id); } catch { /* sem storage */ } },
};

let coursesCache = null;
export async function loadCourses(apiFn, force = false) {
  if (!coursesCache || force) coursesCache = await apiFn();
  return coursesCache;
}
export const invalidateCourses = () => { coursesCache = null; };
export const courseLabel = (c) => `${c.code} · ${c.name}`;
/** Nome curto do curso: "ENGCOMP_PADRAO" -> "ENGCOMP". */
export const courseShort = (c) => (c ? c.name.replace(/_PADRAO$/i, '').replace(/_/g, ' ') : '');
