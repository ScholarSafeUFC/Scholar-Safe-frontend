import { scenarioLabel } from '../api.js';
import { h, card, select, emptyState, fmtInt, fmtPct, courseShort, setChildren, alert, button, techDetails } from '../ui.js';
import { stackedCountChart } from '../charts.js';
import { semIdx, patternTable, METHODS } from '../analytics.js';
import { dataGate, kpi, lead, b, definitionsNote, patternTag, stageTag, riskBadge, outcomeTag, pctOrDash } from '../acomp.js';

export async function render(ctx) {
  const gate = dataGate(ctx, 'Retrospectiva');
  if (gate) return gate;
  const { data, sem, course, onCleanup, method } = ctx;
  const retro = data.retro(method);
  const title = h('h1', { class: 'sr-only', tabindex: '-1' }, `Retrospectiva da lista de ${courseShort(course)}`);

  const closed = retro.filter((x) => !x.pending);
  if (!closed.length) {
    return h('div', { class: 'page' }, title,
      emptyState('Ainda não há semestres fechados com escore', 'A retrospectiva precisa de semestres em que a lista existia e o semestre seguinte já aconteceu.'));
  }

  // Até o semestre do cabeçalho (inclusive): o que se sabia naquela época.
  const sIdx = semIdx(sem);
  const shown = retro.filter((x) => semIdx(x.sem) <= sIdx);
  const known = shown.filter((x) => !x.pending);
  const E = known.reduce((t, x) => t + x.exits, 0);
  const C = known.reduce((t, x) => t + x.caught, 0);

  // ---------------- Gráfico
  const canvas = h('canvas', { role: 'img', 'aria-label': `Saídas por semestre, separadas entre quem estava na lista dos 20% de maior risco e quem estava fora. Total: ${C} de ${E} na lista. Detalhes na tabela abaixo.` });
  const chartTable = h('details', { class: 'chart-table' }, h('summary', {}, 'Ver os dados do gráfico em tabela'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table table-dense' },
      h('thead', {}, h('tr', {}, ['Semestre', 'Não voltaram', 'Estavam na lista', 'Fora da lista', 'Captura'].map((t, i) => h('th', { scope: 'col', class: i ? 'num' : '' }, t)))),
      h('tbody', {}, shown.map((x) => h('tr', {}, h('td', {}, x.sem),
        ...(x.pending ? [h('td', { class: 'num muted', colspan: '4' }, 'o semestre seguinte ainda não aconteceu')]
          : [x.exits, x.caught, x.missed, x.exits ? fmtPct(x.caught / x.exits, 0) : '—'].map((v) => h('td', { class: 'num' }, v)))))))));

  // ---------------- Detalhe do semestre escolhido
  let current = known.some((x) => x.sem === sem) ? sem : known[known.length - 1]?.sem;
  const pick = select(known.map((x) => ({ value: x.sem, label: x.sem })).reverse(), { value: current });
  pick.id = 'retro-sem';
  const detail = h('div', { class: 'stack' });
  const detailTitle = h('h2', { id: 'retro-detail-title' });

  function showDetail(S) {
    current = S;
    pick.value = S;
    chart?.select(shown.findIndex((x) => x.sem === S));
    const x = known.find((k) => k.sem === S);
    const a = x.analysis;
    const alerted = a.rows.filter((r) => r.alert);
    const gone = alerted.filter((r) => r.exit);
    const back = alerted.filter((r) => r.outcome === 'voltou');
    const concl = alerted.filter((r) => r.outcome === 'concluiu');
    const interr = alerted.filter((r) => r.outcome === 'interrupcao');

    detailTitle.textContent = `O que aconteceu com os alertados de ${S}`;
    const table = patternTable(retro, S);
    const personRow = (r) => h('li', { class: 'cl-item compact' },
      h('div', { class: 'cl-body' },
        h('div', { class: 'cl-line' }, h('strong', {}, `Aluno ${r.student.cod}`), stageTag(r), patternTag(r.pattern), h('span', { class: 'muted small' }, `turma ${r.student.first}`)),
        h('p', { class: 'cl-reasons' }, r.reasons.join('; '))),
      h('div', { class: 'cl-side' }, riskBadge(r.band), outcomeTag(r.outcome)));

    setChildren(detail, 
      h('p', { class: 'muted small' }, `Os ${alerted.length} alunos com os 20% maiores escores em ${S} e a situação deles em ${a.next}.`),
      h('div', { class: 'kpis' },
        kpi(h('span', {}, String(gone.length), h('small', {}, ` de ${alerted.length}`)), `não voltaram em ${a.next}`, { tone: 'exit', hint: interr.length ? `${interr.length} voltaram mais tarde (interrupção)` : 'nenhum voltou mais tarde' }),
        kpi(back.length, 'voltaram', { tone: 'info', hint: `${a.rows.filter((r) => !r.alert && r.outcome === 'voltou').length} seguem fora da lista` }),
        kpi(concl.length, 'prováveis conclusões', { tone: 'done', hint: 'saíram com quase todo o curso aprovado' }),
        kpi(x.exits ? fmtPct(x.caught / x.exits, 0) : '—', 'das saídas estavam na lista', { tone: 'neutral', hint: `${x.caught} de ${x.exits} que não voltaram` }),
      ),
      h('h3', { class: 'panel-h' }, 'Quem não voltou, por padrão de trajetória'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'table table-dense' },
        h('caption', { class: 'sr-only' }, `Alertados que não voltaram por padrão, em ${S} e em todos os semestres até ${S}`),
        h('thead', {},
          h('tr', {}, h('th', { scope: 'col', rowspan: '2' }, 'Padrão'), h('th', { scope: 'colgroup', colspan: '3', class: 'num' }, `Alertados de ${S}`), h('th', { scope: 'colgroup', colspan: '3', class: 'num' }, `Todos os semestres até ${S}`)),
          h('tr', {}, ['alertados', 'não voltaram', 'taxa', 'alertados', 'não voltaram', 'taxa'].map((t) => h('th', { scope: 'col', class: 'num' }, t)))),
        h('tbody', {}, table.map((p) => h('tr', {},
          h('th', { scope: 'row' }, patternTag(p.key)),
          h('td', { class: 'num' }, p.now.alerted), h('td', { class: 'num' }, p.now.exits),
          h('td', { class: 'num' }, p.now.alerted ? pctOrDash(p.now.exits / p.now.alerted) : '—'),
          h('td', { class: 'num' }, p.all.alerted), h('td', { class: 'num' }, p.all.exits),
          h('td', { class: 'num' }, p.all.alerted ? pctOrDash(p.all.exits / p.all.alerted) : '—')))))),
      h('p', { class: 'muted small' }, 'Taxa = parte dos alertados que não voltou no semestre seguinte. Padrão lido no semestre do alerta.'),
      h('section', { class: 'cl-section', 'aria-labelledby': 'gone-title' },
        h('div', { class: 'cl-head' }, h('h3', { id: 'gone-title', class: 'panel-h' }, `Não voltaram (${gone.length})`)),
        gone.length ? h('ol', { class: 'cl-items' }, gone.map(personRow)) : h('p', { class: 'muted' }, 'Todos os alertados voltaram.')),
      back.length ? h('details', { class: 'cl-section cl-follow' },
        h('summary', {}, h('span', { class: 'cl-follow-title' }, `Voltaram (${back.length})`)),
        h('ol', { class: 'cl-items' }, back.map(personRow))) : null,
      h('p', { class: 'muted small' }, 'Um aluno que voltou não é sucesso da lista nem fracasso: esta tela não mede o efeito de contatos.'),
    );
  }

  let chart = null;
  requestAnimationFrame(() => {
    chart = stackedCountChart(canvas, {
      labels: shown.map((x) => (x.pending ? `${x.sem} ?` : x.sem)),
      series: [
        { label: 'estavam entre os 20% de maior risco', data: shown.map((x) => (x.pending ? null : x.caught)), color: '--series-1' },
        { label: 'estavam fora da lista', data: shown.map((x) => (x.pending ? null : x.missed)), color: '--series-2' },
      ],
      selected: shown.findIndex((x) => x.sem === current),
      yTitle: 'Alunos que não voltaram',
      onSelect: (i) => { const x = shown[i]; if (x && !x.pending) showDetail(x.sem); },
    });
  });
  // Comparação dos escores: acompanha o cálculo do CMF enquanto ele roda no backend.
  const compareHost = h('div');
  const drawCompare = () => setChildren(compareHost, compareCard(data, sem));
  const onProgress = (e) => { if (e.detail.courseId === data.courseId) drawCompare(); };
  document.addEventListener('cmfprogress', onProgress);
  drawCompare();

  onCleanup(() => { chart?.destroy(); document.removeEventListener('cmfprogress', onProgress); });
  pick.addEventListener('change', () => showDetail(pick.value));
  showDetail(current);

  return h('div', { class: 'page' }, title,
    lead('A lista olhando para trás: em cada semestre, quem estava entre os ', b('20% de maior escore'),
      ', quantos alunos não voltaram e quantas dessas saídas a lista teria pego. ',
      E ? ['Até ', b(sem), ', ', b(`${fmtInt(C)} de ${fmtInt(E)}`), ` saídas (${fmtPct(C / E, 0)}) estavam na lista do último semestre que cursaram`,
        method === 'cmf' ? ' (escore histórico + CMF). ' : '. '] : '',
      'É isso que diz se a lista está funcionando.'),
    compareHost,
    card('Saídas a cada semestre, e quantas a lista teria pego', [h('div', { class: 'chart-box' }, canvas), chartTable], {
      id: 'retro-chart',
      description: 'Cada lista usa só o que se sabia ao fechar aquele semestre. "Saída" = cursou o semestre e não voltou no seguinte (prováveis conclusões não contam). Clique numa coluna para ver os alertados daquele semestre.',
    }),
    h('section', { class: 'card', 'aria-labelledby': 'retro-detail-title' },
      h('div', { class: 'card-head' }, detailTitle,
        h('div', { class: 'fctl inline' }, h('label', { for: 'retro-sem' }, 'Semestre'), pick)),
      detail),
    definitionsNote(method));
}

/** Captura das saídas por escore (histórico, histórico + CMF, só CMF) até o semestre S. */
function compareCard(data, S) {
  const c = data.model.hasCmf ? { status: 'ready' } : data.cmf;
  const title = 'O CMF melhora a lista?';
  const desc = 'Os três escores alertam o mesmo número de alunos (os 20% de maior escore de cada semestre); muda só quem entra na lista. Cada CMF é treinado só com as notas lançadas até o seu semestre.';

  if (c.status !== 'ready') {
    let body;
    if (c.status === 'missing') {
      body = alert('warning', 'A comparação com o CMF ainda não está disponível neste servidor', [
        h('p', {}, 'O servidor precisa ser atualizado pela equipe técnica. A retrospectiva do escore histórico continua valendo.'),
        techDetails(h('p', {}, 'Falta a rota GET /api/courses/{id}/cmf-scores. Atualize o ScholarSafe-Backend para a versão com frontend_api.py e cmf_trajectories.py (instruções no README).'))]);
    } else if (c.status === 'error') {
      body = alert('error', 'O cálculo do CMF falhou', [h('p', {}, c.detail),
        h('div', { class: 'form-actions', style: 'justify-content:flex-start' },
          button('Tentar de novo', { variant: 'secondary', size: 'sm', onClick: () => data.retryCmf() }),
          h('a', { class: 'btn btn-ghost btn-sm', href: '#/cmf' }, 'Trocar modelo ou cenário'))]);
    } else {
      const pctDone = c.total ? c.done / c.total : 0;
      body = h('div', { class: 'stack' },
        h('p', {}, `Treinando um CMF por semestre no backend: ${c.total ? `${c.done} de ${c.total} semestres` : 'preparando'}`,
          c.elapsed ? ` · ${Math.round(c.elapsed)} s até agora` : '', '.'),
        h('span', { class: 'progress-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(c.total || 1), 'aria-valuenow': String(c.done || 0), 'aria-label': 'Semestres calculados' },
          h('span', { style: `width:${pctDone * 100}%` })),
        h('p', { class: 'muted small' }, 'Leva de segundos a cerca de um minuto por curso e só acontece uma vez por versão dos dados, do contexto e do modelo (o resultado fica guardado no backend). Pode navegar pelas outras telas enquanto isso; a comparação aparece aqui ao terminar.'));
    }
    return card(title, body, { id: 'cmp-scores', description: desc });
  }

  const sIdx = semIdx(S);
  const per = METHODS.map((m) => {
    const known = data.retro(m.key).filter((x) => !x.pending && semIdx(x.sem) <= sIdx);
    return { ...m, known, E: known.reduce((t, x) => t + x.exits, 0), C: known.reduce((t, x) => t + x.caught, 0) };
  });
  const best = Math.max(...per.map((p) => (p.E ? p.C / p.E : 0)));
  const base = per[0];

  const summary = h('div', { class: 'table-wrap' }, h('table', { class: 'table facts' },
    h('caption', { class: 'sr-only' }, `Saídas que estavam na lista, por escore, até ${S}`),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Escore'), h('th', { scope: 'col', class: 'num' }, 'Saídas na lista'),
      h('th', { scope: 'col' }, 'Captura'), h('th', { scope: 'col', class: 'num' }, 'Diferença para o histórico'))),
    h('tbody', {}, per.map((p) => {
      const rate = p.E ? p.C / p.E : null;
      const diff = p.C - base.C;
      return h('tr', {},
        h('th', { scope: 'row' }, p.label, rate !== null && rate === best ? h('span', { class: 'muted small' }, ' · maior captura') : null),
        h('td', { class: 'num' }, `${fmtInt(p.C)} de ${fmtInt(p.E)}`),
        h('td', { class: 'bar-cell' }, h('span', { class: 'rate' },
          h('span', { class: 'rate-track', 'aria-hidden': 'true' }, h('span', { class: 'rate-fill', style: `width:${(rate || 0) * 100}%` })),
          h('span', { class: 'rate-value' }, pctOrDash(rate, 1)))),
        h('td', { class: 'num' }, p.key === 'base' ? '—' : `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${fmtInt(Math.abs(diff))} saídas`));
    }))));

  const sems = base.known.map((x) => x.sem);
  const bySem = (p, s) => p.known.find((x) => x.sem === s);
  const detail = h('details', { class: 'chart-table' }, h('summary', {}, 'Ver a captura semestre a semestre'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'table table-dense' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Semestre'), h('th', { scope: 'col', class: 'num' }, 'Não voltaram'),
        per.map((p) => h('th', { scope: 'col', class: 'num' }, p.label)))),
      h('tbody', {}, sems.map((s) => h('tr', {}, h('td', {}, s), h('td', { class: 'num' }, bySem(base, s).exits),
        per.map((p) => { const x = bySem(p, s); return h('td', { class: 'num' }, x ? `${x.caught} (${x.exits ? fmtPct(x.caught / x.exits, 0) : '—'})` : '—'); })))))));

  const meta = data.model.cmfMeta;
  const modelNote = meta?.model_id
    ? h('p', { class: 'muted small' }, `CMF: modelo nº ${meta.model_id}, dados de ingresso ${scenarioLabel(meta.scenario)}; `,
      `${fmtPct((meta.students_with_context || 0) / (meta.students || 1), 0)} dos alunos com contexto. `,
      h('a', { href: '#/cmf' }, 'Trocar modelo ou cenário'), '.')
    : null;
  return card(title, [summary, detail, modelNote,
    h('p', { class: 'muted small' }, 'Para usar o escore com CMF nas outras abas, escolha "Histórico + CMF" no campo Escore do cabeçalho. Poucas saídas de diferença podem ser acaso: compare também semestre a semestre.')],
  { id: 'cmp-scores', description: desc });
}
