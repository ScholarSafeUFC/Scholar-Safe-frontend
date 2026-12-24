import { h, icon, card, select, emptyState, fmtInt, fmtPct, fmtGrade, gradeBadge, courseShort, toast, setChildren } from '../ui.js';
import { PATTERNS, STAGES, APPROVAL, patternLabel } from '../analytics.js';
import { contacts } from '../course-data.js';
import { dataGate, kpi, riskBadge, patternTag, stageTag, outcomeTag, bandLabel, pctOrDash } from '../acomp.js';

export async function render(ctx) {
  const gate = dataGate(ctx, 'Lista de contato');
  if (gate) return gate;
  const { data, sem, course, query, method } = ctx;
  const { model } = data;
  const a = data.analysis(sem, method);
  const title = h('h1', { class: 'sr-only', tabindex: '-1' }, `Lista de contato de ${courseShort(course)} em ${sem}`);

  if (!a.rows.length) {
    return h('div', { class: 'page' }, title,
      emptyState('Sem escore neste semestre', `O escore usa o que aconteceu nos semestres anteriores a ${sem}, e ainda não há histórico suficiente. Escolha um semestre mais recente no cabeçalho.`));
  }

  // ---------------- Filtros (o ranking é sempre o do curso inteiro; filtros só escondem)
  const capKey = `ss-cap:${course.id}`;
  let capStored; try { capStored = Number(localStorage.getItem(capKey)); } catch { /* sem storage */ }
  const capacity = h('input', { type: 'number', title: 'Quantos alunos a coordenação consegue contatar neste semestre', min: '1', max: String(a.rows.length), step: '1', id: 'f-cap', value: String(capStored > 0 ? Math.min(capStored, a.rows.length) : a.alertCount) });
  const cohortOpts = [...new Set(a.rows.map((r) => r.student.first))].sort().reverse();
  const turma = select(cohortOpts.map((s) => ({ value: s, label: s })), { placeholder: 'todas', value: cohortOpts.includes(query.turma) ? query.turma : '' });
  turma.id = 'f-turma';
  const stage = select(STAGES.map((s) => ({ value: s.key, label: s.label })), { placeholder: 'todas' });
  stage.id = 'f-stage';
  const pattern = select(PATTERNS.map((p) => ({ value: p.key, label: p.label })), { placeholder: 'todos' });
  pattern.id = 'f-pattern';
  const search = h('input', { type: 'search', id: 'f-search', placeholder: 'código do aluno', inputmode: 'numeric', autocomplete: 'off', 'aria-keyshortcuts': '/', dataset: { shortcut: 'search' } });
  const hideDone = h('input', { type: 'checkbox', id: 'f-hide' });

  const ctl = (label, id, el) => h('div', { class: 'fctl' }, h('label', { for: id }, label), el);
  const filters = h('div', { class: 'filterbar', role: 'search', 'aria-label': 'Filtros da lista' },
    ctl('Capacidade', 'f-cap', capacity),
    ctl('Turma de ingresso', 'f-turma', turma),
    ctl('Etapa no curso', 'f-stage', stage),
    ctl('Padrão', 'f-pattern', pattern),
    ctl('Buscar aluno', 'f-search', search),
    h('label', { class: 'check fctl-check' }, hideDone, 'ocultar contatados'));

  // ---------------- Estrutura
  const progress = h('div', { class: 'progress-line' });
  const kpis = h('div', { class: 'kpis kpis-3' });
  const listHost = h('div', { class: 'contact-list', 'aria-live': 'polite' });
  const panel = h('aside', { class: 'student-panel', 'aria-label': 'Trajetória do aluno' },
    h('p', { class: 'muted center panel-empty' }, 'Clique num aluno para ver a trajetória.'));
  const csvBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, icon('download'), h('span', {}, 'Baixar lista (CSV)'));

  let selected = null;
  let followOpen = false; // o grupo "Acompanhar" continua aberto quando a lista é redesenhada
  const done = () => contacts.all(course.id, sem);

  function cap() {
    const n = Math.round(Number(capacity.value));
    return Number.isFinite(n) && n > 0 ? Math.min(n, a.rows.length) : a.alertCount;
  }

  function visible() {
    const q = search.value.trim();
    const marks = done();
    return a.rows.filter((r) => (!turma.value || r.student.first === turma.value)
      && (!stage.value || r.stage === stage.value)
      && (!pattern.value || r.pattern === pattern.value)
      && (!q || r.student.cod.includes(q))
      && (!hideDone.checked || !marks[r.student.cod]));
  }

  function draw() {
    const c = cap();
    const marks = done();
    const rows = visible();
    const contactSet = rows.filter((r) => r.rank <= c);
    const follow = rows.filter((r) => r.rank > c && r.band !== 'baixo');
    const doneCount = a.rows.filter((r) => r.rank <= c && marks[r.student.cod]).length;

    setChildren(progress, 
      h('span', {}, 'contatos feitos: ', h('strong', {}, `${doneCount} de ${c}`)),
      h('span', { class: 'progress-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(c), 'aria-valuenow': String(doneCount), 'aria-label': 'Contatos feitos' },
        h('span', { style: `width:${(doneCount / c) * 100}%` })),
      h('span', { class: 'muted small' }, 'marcações ficam salvas neste navegador'));

    const contactAll = a.rows.filter((r) => r.rank <= c);
    setChildren(kpis, 
      kpi(c, `contatar neste semestre`, { tone: 'risk', hint: `até a capacidade · ${fmtPct(c / a.rows.length, 0)} de quem cursou ${sem}` }),
      kpi(a.rows.filter((r) => r.rank > c && r.band !== 'baixo').length, 'acompanhar além da capacidade', { tone: 'info', hint: 'faixa alta ou moderada fora dos contatos' }),
      kpi(a.outcomeKnown ? contactAll.filter((r) => r.exit).length : '—', a.outcomeKnown ? `dos contatos não voltaram em ${a.next}` : `desfecho em ${a.next}`, { tone: 'exit', hint: a.outcomeKnown ? 'semestre já fechado: desfecho conhecido' : 'ainda não aconteceu' }),
    );

    const patternSummary = (list) => PATTERNS.map((p) => [p, list.filter((r) => r.pattern === p.key).length])
      .filter(([, n]) => n).map(([p, n]) => `${n} ${p.label}`).join(' · ');

    const sections = [];
    sections.push(h('section', { class: 'cl-section', 'aria-labelledby': 'cl-now' },
      h('div', { class: 'cl-head' },
        h('h2', { id: 'cl-now' }, 'Contatar neste semestre'),
        h('span', { class: 'muted small' }, patternSummary(contactSet))),
      h('p', { class: 'muted small cl-sub' }, `As ${c} primeiras posições do curso, a capacidade declarada${rows.length !== a.rows.length ? ` · ${contactSet.length} aparecem com os filtros` : ''}.`),
      contactSet.length ? h('ol', { class: 'cl-items' }, contactSet.map((r) => item(r, marks))) : h('p', { class: 'muted cl-empty' }, 'Nenhum aluno com esses filtros.')));

    if (follow.length) {
      const list = h('ol', { class: 'cl-items' });
      if (followOpen) list.append(...follow.map((r) => item(r, marks)));
      const det = h('details', { class: 'cl-section cl-follow', open: followOpen },
        h('summary', {}, h('span', { class: 'cl-follow-title' }, `Acompanhar · além da capacidade (${follow.length})`),
          h('span', { class: 'muted small' }, patternSummary(follow))),
        list);
      det.addEventListener('toggle', () => {
        followOpen = det.open;
        if (det.open && !list.children.length) list.append(...follow.map((r) => item(r, marks)));
      });
      sections.push(det);
    }
    setChildren(listHost, ...sections);
  }

  function item(r, marks) {
    const cod = r.student.cod;
    const isDone = Boolean(marks[cod]);
    const mark = h('button', { type: 'button', class: `btn btn-sm mark-btn${isDone ? ' is-done' : ''}`, 'aria-pressed': String(isDone), 'aria-label': `${isDone ? 'Desmarcar' : 'Marcar'} contato com o aluno ${cod}` },
      isDone ? icon('check') : null, h('span', {}, isDone ? `contatado ${new Date(marks[cod]).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}` : 'marcar contato'));
    mark.addEventListener('click', () => {
      const on = contacts.toggle(course.id, sem, cod);
      toast(on ? `Contato com o aluno ${cod} registrado.` : `Marcação do aluno ${cod} removida.`);
      draw();
      listHost.querySelector(`[data-cod="${cod}"] .mark-btn`)?.focus();
    });
    const open = h('button', { type: 'button', class: 'student-link', 'aria-expanded': String(selected === cod), 'aria-controls': 'student-panel' }, `Aluno ${cod}`);
    open.addEventListener('click', () => { selected = cod; showStudent(r); listHost.querySelectorAll('.cl-item').forEach((el) => el.classList.toggle('selected', el.dataset.cod === cod)); });
    return h('li', { class: `cl-item${selected === cod ? ' selected' : ''}${isDone ? ' done' : ''}`, dataset: { cod } },
      mark,
      h('span', { class: 'cl-rank', 'aria-label': `posição ${r.rank}` }, String(r.rank).padStart(2, '0')),
      h('div', { class: 'cl-body' },
        h('div', { class: 'cl-line' }, open, stageTag(r), h('span', { class: 'muted small' }, `turma ${r.student.first}`),
          patternTag(r.pattern, r.pattern === 'persistente' && r.streak >= 2 ? `${r.streak}º sem. seguido` : null)),
        h('p', { class: 'cl-reasons' }, r.reasons.join('; '))),
      h('div', { class: 'cl-side' }, riskBadge(r.band), outcomeTag(a.outcomeKnown ? r.outcome : null)));
  }

  // ---------------- Painel da trajetória
  function showStudent(r) {
    const s = r.student;
    const sIdx = r.idx;
    const rowsT = s.terms.map((t) => {
      const after = t.idx > sIdx;
      return h('tr', { class: `${t.idx === sIdx ? 'current' : ''}${after ? ' after' : ''}` },
        h('th', { scope: 'row' }, t.sem, after ? h('span', { class: 'sr-only' }, ' (depois do semestre analisado)') : null),
        h('td', { class: 'num' }, `${t.a}/${t.n}`),
        h('td', { class: 'bar-cell' }, h('span', { class: 'rate' },
          h('span', { class: 'rate-track', 'aria-hidden': 'true' }, h('span', { class: `rate-fill appr${t.share < 0.5 ? ' low' : ''}`, style: `width:${t.share * 100}%` })),
          h('span', { class: 'rate-value' }, fmtPct(t.share, 0)))),
        h('td', { class: 'num' }, fmtGrade(t.sum / t.n)));
    });
    const term = s.byIdx.get(sIdx);
    const grades = [...term.grades].sort((x, y) => x[1] - y[1]);
    const sc = r.score;

    setChildren(panel, 
      h('div', { class: 'panel-head' },
        h('h2', { id: 'student-panel-title', tabindex: '-1' }, `Aluno ${s.cod}`),
        riskBadge(r.band)),
      h('p', { class: 'muted small' }, `turma ${s.first} · ${r.semNum}º semestre em ${sem} · posição ${r.rank} de ${a.rows.length}`),
      h('div', { class: 'panel-tags' }, patternTag(r.pattern), outcomeTag(a.outcomeKnown ? r.outcome : null)),
      h('p', { class: 'panel-score' },
        'Na mesma situação, ', h('strong', {}, pctOrDash(sc.value)), ' dos alunos não voltaram no semestre seguinte',
        h('span', { class: 'muted small' }, sc.withCmf
          ? (sc.n ? ` (${sc.exits} de ${sc.n} alunos na mesma situação e mesma faixa do CMF, suavizado pela taxa sem o CMF: ${pctOrDash(sc.base.value)})` : ` (nenhum caso antes com a mesma faixa do CMF: usa a taxa sem o CMF)`)
          : sc.n ? ` (${sc.exits} de ${sc.n} alunos nessa mesma situação, suavizado pela faixa de aprovação)` : ' (nenhum caso idêntico antes: usa a taxa da faixa de aprovação e etapa)')),
      r.cmf !== null && r.cmf !== undefined ? h('p', { class: 'muted small' },
        'O CMF, treinado só com as notas até ', sem, ', prevê média ', h('strong', {}, fmtGrade(r.cmf)),
        ' nas disciplinas que o aluno ainda não aprovou', r.method === 'base' ? ' (não entra no escore histórico).' : '.') : null,
      h('h3', { class: 'panel-h' }, 'Trajetória'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table table-dense traj' },
        h('caption', { class: 'sr-only' }, `Aprovação por semestre do aluno ${s.cod}`),
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Semestre'), h('th', { scope: 'col', class: 'num' }, 'Aprov.'), h('th', { scope: 'col' }, 'Aprovação'), h('th', { scope: 'col', class: 'num' }, 'Média'))),
        h('tbody', {}, rowsT))),
      s.lastIdx > sIdx ? h('p', { class: 'muted small' }, 'Linhas esmaecidas: semestres depois do analisado.') : null,
      h('h3', { class: 'panel-h' }, `Notas em ${sem}`),
      h('ul', { class: 'grade-list' }, grades.map(([d, g]) => h('li', {}, h('span', { class: 'truncate' }, model.disciplines[d] ?? `Disciplina ${d}`), gradeBadge(g)))),
      h('p', { class: 'muted small' }, `Aprovou = nota ≥ ${APPROVAL}.`),
      h('div', { class: 'panel-actions' },
        h('a', { class: 'btn btn-secondary btn-sm', href: `#/historico?aluno=${encodeURIComponent(s.cod)}` }, icon('history'), h('span', {}, 'Ver no histórico')),
        h('a', { class: 'btn btn-secondary btn-sm', href: `#/validacao?aluno=${encodeURIComponent(s.cod)}&sem=${sem}` }, icon('validate'), h('span', {}, `Validar previsão de ${sem}`)),
        h('a', { class: 'btn btn-secondary btn-sm', href: `#/cmf?aluno=${encodeURIComponent(s.cod)}` }, icon('activity'), h('span', {}, 'Prever as próximas notas'))),
    );
    panel.id = 'student-panel';
    if (matchMedia('(max-width: 980px)').matches) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    panel.querySelector('h2').focus({ preventScroll: true });
  }

  // ---------------- CSV da lista de contato
  csvBtn.addEventListener('click', () => {
    const c = cap();
    const marks = done();
    const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const withCmf = model.hasCmf;
    const lines = [['posicao', 'aluno', 'turma', 'semestre_no_curso', 'padrao', 'faixa', 'escore', ...(withCmf ? ['media_prevista_cmf'] : []), 'motivos', 'contatado_em'].join(';')];
    a.rows.filter((r) => r.rank <= c).forEach((r) => lines.push([
      r.rank, r.student.cod, r.student.first, r.semNum, patternLabel(r.pattern), bandLabel(r.band),
      r.score.value.toFixed(3).replace('.', ','),
      ...(withCmf ? [r.cmf === null || r.cmf === undefined ? '' : r.cmf.toFixed(2).replace('.', ',')] : []),
      r.reasons.join('; '), marks[r.student.cod] || '',
    ].map(esc).join(';')));
    const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    h('a', { href: url, download: `lista-contato_${course.code}_${sem}${a.method === 'cmf' ? '_cmf' : ''}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  [turma, stage, pattern, hideDone].forEach((el) => el.addEventListener('change', draw));
  search.addEventListener('input', draw);
  capacity.addEventListener('change', () => {
    capacity.value = String(cap());
    try { localStorage.setItem(capKey, capacity.value); } catch { /* sem storage */ }
    draw();
  });

  // Vindo da visão do curso (?aluno=): já abre a trajetória e destaca o aluno na lista.
  const pre = query.aluno ? a.rows.find((r) => r.student.cod === String(query.aluno)) : null;
  if (pre) {
    selected = pre.student.cod;
    if (pre.rank > cap() && pre.band !== 'baixo') followOpen = true;
  }
  draw();
  if (pre) showStudent(pre);

  const outcomeNote = a.outcomeKnown
    ? h('p', { class: 'note' }, icon('info'), `Semestre já fechado: cada aluno mostra o que aconteceu em ${a.next}. Use para conferir a lista, não para julgar contatos.`)
    : null;

  return h('div', { class: 'page' }, title,
    filters,
    h('div', { class: 'list-toolbar' }, progress, csvBtn),
    kpis, outcomeNote,
    h('div', { class: 'list-layout' },
      card(null, listHost, { cls: 'card-flush' }),
      panel));
}
