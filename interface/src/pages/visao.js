import { h, icon, card, fmtInt, fmtPct, linkButton, courseShort } from '../ui.js';
import { semIdx, prevSem, cohortsAt, approvalFacts, PATTERNS } from '../analytics.js';
import { dataGate, kpi, lead, b, definitionsNote, pctOrDash, riskBadge, patternTag, stageTag, outcomeTag, bandLabel } from '../acomp.js';

const TOP_ALERTS = 6; // quantos alertas a visão mostra antes de mandar para a lista completa

// Situações de cada turma, na ordem em que aparecem na barra (e na legenda).
// A ordem das cores foi validada para daltonismo (vizinhas distinguíveis): não reordene.
const STATUSES = [
  { key: 'alto', label: 'cursando · risco alto' },
  { key: 'moderado', label: 'cursando · risco moderado' },
  { key: 'baixo', label: 'cursando · risco baixo' },
  { key: 'concluiu', label: 'provável conclusão' },
  { key: 'interrupcao', label: 'interrupção' },
  { key: 'saiu', label: 'saiu do curso' },
];

export async function render(ctx) {
  const gate = dataGate(ctx, 'Visão do curso');
  if (gate) return gate;
  const { data, sem, course, method } = ctx;
  const { model } = data;
  const a = data.analysis(sem, method);
  const retro = data.retro(method);
  const sIdx = semIdx(sem);

  // Saídas do semestre anterior (quem cursou S-1 e não está em S).
  const prev = prevSem(sem);
  const prevA = model.semesters.includes(prev) ? data.analysis(prev, method) : null;
  const prevRows = prevA ? [...prevA.rows, ...prevA.unscored] : [];
  const prevExits = prevRows.filter((r) => r.exit).length;
  const prevConcl = prevRows.filter((r) => r.outcome === 'concluiu').length;

  // Captura acumulada: semestres cujo desfecho já era conhecido ao fechar S.
  const past = retro.filter((x) => !x.pending && semIdx(x.sem) + 1 <= sIdx);
  const E = past.reduce((t, x) => t + x.exits, 0);
  const C = past.reduce((t, x) => t + x.caught, 0);

  const cohorts = cohortsAt(model, a);
  const alerted = a.rows.filter((r) => r.alert);
  const newAlerts = alerted.filter((r) => r.semNum <= 2).length;
  const lateAlerts = alerted.filter((r) => r.semNum >= 9).length;
  const topCohort = [...cohorts].sort((x, y) => y.alto - x.alto)[0];
  const total = a.rows.length + a.unscored.length;

  const thisExits = a.outcomeKnown ? a.rows.filter((r) => r.exit) : [];

  const summary = lead(
    `Em ${sem}, `, b(fmtInt(total)), ` alunos cursaram ${courseShort(course)}. `,
    ...(a.rows.length ? [
      b(fmtInt(a.alertCount)), ` estão na faixa de risco alto de não voltar em ${a.next}: `,
      b(fmtInt(newAlerts)), ' no 1º ano do curso e ', b(fmtInt(lateAlerts)), ' com 9 semestres ou mais. ',
      topCohort && topCohort.alto ? ['A turma com mais alunos em risco alto é a de ', b(topCohort.sem), ` (${topCohort.alto}). `] : '',
    ] : ['Ainda não há semestres anteriores suficientes para calcular o escore. ']),
    ...(prevA && prevA.outcomeKnown ? [`No semestre anterior (${prev}), `, b(fmtInt(prevExits)), ' não voltaram',
      prevConcl ? ` (${prevConcl} prováveis conclusões não entram na conta)` : '', '. '] : []),
    ...(E ? ['Nos semestres já observados, a lista dos 20% de maior risco reuniu ', b(fmtPct(C / E, 0)), ` de quem não voltou (${C} de ${E}).`] : []),
    ...(a.outcomeKnown ? [' Desfecho conhecido: ', b(fmtInt(thisExits.length)), ` não voltaram em ${a.next}, `,
      b(fmtInt(thisExits.filter((r) => r.alert).length)), ' deles estavam na lista.'] : []),
  );

  const kpis = h('div', { class: 'kpis' },
    kpi(total, `cursaram ${sem}`, { hint: 'alunos com ao menos uma nota no semestre' }),
    kpi(a.alertCount, 'em risco alto', {
      tone: 'risk',
      hint: `20% de maior escore · ${newAlerts} no 1º ano`,
      action: a.alertCount ? linkButton('abrir lista de contato', '#/lista', { variant: 'secondary' }) : null,
    }),
    kpi(prevA?.outcomeKnown ? prevExits : '—', `não voltaram após ${prev}`, { tone: 'exit', hint: prevA ? `de ${fmtInt(prevRows.length)} que cursaram ${prev}` : 'semestre anterior fora dos dados' }),
    kpi(prevA?.outcomeKnown ? prevConcl : '—', `prováveis conclusões após ${prev}`, { tone: 'done', hint: `saíram com ${model.concludeAt === Infinity ? '—' : model.concludeAt}+ disciplinas aprovadas` }),
    kpi(E ? fmtPct(C / E, 0) : '—', 'das saídas estavam na lista', { tone: 'info', hint: E ? `${C} de ${E} nos semestres já observados` : 'sem semestres observados antes deste' }),
  );

  return h('div', { class: 'page' },
    h('h1', { class: 'sr-only', tabindex: '-1' }, `Visão do curso ${courseShort(course)} em ${sem}`),
    summary, kpis,
    alerted.length ? h('div', { class: 'grid-main' }, alertsCard(a, alerted), patternsCard(a, alerted)) : null,
    cohortCard(cohorts, sem, a),
    factsCard(a),
    definitionsNote(a.method));
}

/** Os primeiros da lista de contato, com o motivo principal; cada linha abre o aluno na lista. */
function alertsCard(a, alerted) {
  const top = alerted.slice(0, TOP_ALERTS);
  const list = h('ul', { class: 'alert-list' }, top.map((r) => {
    const cod = r.student.cod;
    const label = `Posição ${r.rank}: aluno ${cod}, faixa ${bandLabel(r.band)}, ${r.reasons[0]}. Abrir na lista de contato.`;
    return h('li', {},
      h('a', { class: 'alert-row', href: `#/lista?aluno=${encodeURIComponent(cod)}`, 'aria-label': label },
        h('span', { class: 'alert-rank', 'aria-hidden': 'true' }, String(r.rank).padStart(2, '0')),
        h('span', { class: 'alert-main' },
          h('span', { class: 'cl-line' }, h('span', { class: 'alert-name' }, `Aluno ${cod}`), stageTag(r), patternTag(r.pattern)),
          h('span', { class: 'alert-why' }, r.reasons[0])),
        h('span', { class: 'alert-side' }, riskBadge(r.band), outcomeTag(a.outcomeKnown ? r.outcome : null))));
  }));
  return card('Alertas para análise', list, {
    id: 'top-alerts',
    eyebrow: `Maiores escores em ${a.sem}`,
    description: `Os ${top.length} primeiros dos ${fmtInt(alerted.length)} alunos na faixa de risco alto. Clique para abrir a trajetória na lista de contato.`,
    actions: h('a', { class: 'text-link', href: '#/lista' }, 'Abrir lista completa', icon('arrowR')),
  });
}

/** Como os alertados se distribuem entre os padrões de trajetória (o "porquê" mais comum). */
function patternsCard(a, alerted) {
  const counts = PATTERNS.map((p) => ({ ...p, n: alerted.filter((r) => r.pattern === p.key).length }))
    .filter((p) => p.n).sort((x, y) => y.n - x.n);
  const max = Math.max(1, ...counts.map((c) => c.n));
  const bars = h('ul', { class: 'hbars' }, counts.map((c) => h('li', { class: 'hbar' },
    h('span', { class: 'hbar-label', title: c.hint }, c.label),
    h('span', { class: 'hbar-track', 'aria-hidden': 'true' }, h('span', { class: 'hbar-fill', style: `width:${(c.n / max) * 100}%` })),
    h('span', { class: 'hbar-value' }, fmtInt(c.n), h('small', {}, ` · ${fmtPct(c.n / alerted.length, 0)}`)))));
  const defs = h('details', { class: 'chart-table' }, h('summary', {}, 'O que significa cada padrão?'),
    h('ul', { class: 'hbars-note' }, counts.map((c) => h('li', {}, h('strong', {}, c.label), `: ${c.hint}.`))));
  return card('Padrões entre os alertados', [bars, defs], {
    id: 'alert-patterns',
    eyebrow: `${fmtInt(alerted.length)} alunos em risco alto`,
    description: 'Padrão de trajetória lido no próprio semestre. Mostra o que é mais comum entre os alertados, não a causa da saída.',
  });
}

function cohortCard(cohorts, sem, a) {
  const legend = h('ul', { class: 'legend' }, STATUSES.map((s) => h('li', {}, h('span', { class: `sw st-${s.key}`, 'aria-hidden': 'true' }), s.label)));
  const rows = h('ul', { class: 'cohorts' }, cohorts.map((g) => {
    const saiuPct = g.total ? g.saiu / g.total : 0;
    const name = `Turma ${g.sem}, ${g.semNum}º semestre: ${g.total} alunos, ` +
      STATUSES.filter((s) => g[s.key]).map((s) => `${g[s.key]} ${s.label}`).join(', ');
    return h('li', {},
      h('a', { class: 'cohort-row', href: `#/lista?turma=${g.sem}`, 'aria-label': `${name}. Abrir a lista desta turma.` },
        h('span', { class: 'cohort-name' }, h('strong', {}, g.sem), h('span', { class: 'muted' }, ` · ${g.semNum}º sem.`)),
        h('span', { class: 'segbar', 'aria-hidden': 'true' },
          STATUSES.filter((s) => g[s.key]).map((s) => h('span', {
            class: `seg st-${s.key}`, style: `flex-grow:${g[s.key]}`, title: `${s.label}: ${g[s.key]} (${fmtPct(g[s.key] / g.total, 0)})`,
          }))),
        h('span', { class: 'cohort-note' }, `${g.total} · ${g.cursam} cursam · ${g.alto} alto · saiu ${fmtPct(saiuPct, 0)}`)));
  }));

  const table = h('details', { class: 'chart-table' }, h('summary', {}, 'Ver as turmas em tabela'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table table-dense' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Turma'), h('th', { scope: 'col', class: 'num' }, 'Alunos'),
        STATUSES.map((s) => h('th', { scope: 'col', class: 'num' }, s.label)))),
      h('tbody', {}, cohorts.map((g) => h('tr', {}, h('td', {}, `${g.sem} (${g.semNum}º sem.)`), h('td', { class: 'num' }, g.total),
        STATUSES.map((s) => h('td', { class: 'num' }, g[s.key]))))))));

  return card(`Turmas de ingresso ao fechar ${sem}`, [legend, rows, table], {
    id: 'cohorts',
    description: 'Cada barra é uma turma inteira: quem cursa (pela faixa de risco de não voltar no próximo semestre), quem está em interrupção, quem provavelmente concluiu e quem saiu. Clique numa turma para abrir a lista dela.'
      + (a.outcomeKnown ? '' : ' Interrupção só aparece em semestres já fechados: hoje não dá para saber quem voltará depois.'),
  });
}

function factsCard(a) {
  const facts = approvalFacts(a);
  const rateCell = (f) => h('td', { class: 'bar-cell' },
    h('span', { class: 'rate' },
      h('span', { class: 'rate-track', 'aria-hidden': 'true' }, h('span', { class: 'rate-fill', style: `width:${(f.rate || 0) * 100}%` })),
      h('span', { class: 'rate-value' }, pctOrDash(f.rate)),
      h('span', { class: 'muted small' }, f.n ? ` de ${fmtInt(f.n)}` : '')));
  const body = h('div', { class: 'table-wrap' },
    h('table', { class: 'table facts' },
      h('caption', { class: 'sr-only' }, `Situação em ${a.sem} e taxa histórica de alunos que não voltaram no semestre seguinte`),
      h('thead', {}, h('tr', {},
        h('th', { scope: 'col' }, `Situação em ${a.sem}`), h('th', { scope: 'col', class: 'num' }, 'Alunos'),
        h('th', { scope: 'col' }, 'Não voltaram no semestre seguinte (histórico do curso)'))),
      h('tbody', {}, facts.map((f) => h('tr', {},
        h('th', { scope: 'row' }, f.label),
        h('td', { class: 'num' }, fmtInt(f.count)),
        rateCell(f))))));
  return card('O que o histórico escolar já mostra', body, {
    id: 'facts',
    description: 'Fatos do histórico, sem modelo: a aprovação de cada aluno neste semestre e, nos semestres anteriores deste curso, quantos dos alunos na mesma situação não voltaram no semestre seguinte.',
  });
}
