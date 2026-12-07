// Acompanhamento de permanência: indicadores calculados só a partir das notas.
// Sem DOM: recebe a resposta de GET /api/courses/{id}/trajectories e devolve números.
//
// Definições (as mesmas que a interface explica ao usuário):
// - aprovou: nota final >= APPROVAL (regra da UFC após a avaliação final).
// - não voltou: cursou o semestre S e não tem nota em S+1 (o semestre do calendário,
//   não o próximo observado). Quem voltou depois disso estava "em interrupção".
// - provável conclusão: saiu com pelo menos `concludeAt` disciplinas aprovadas
//   (85% do percentil 95 do curso). Não conta como saída.
// - escore: taxa histórica de "não voltou" dos alunos na mesma situação
//   (aprovação no semestre × etapa no curso × padrão de trajetória), usando apenas
//   semestres cujo desfecho já era conhecido em S.
// - escore com CMF (opcional): o mesmo escore com mais um nível, a faixa da média que o
//   CMF prevê nas disciplinas que o aluno ainda não aprovou. O backend treina um CMF por
//   semestre só com as notas até ele (GET /api/courses/{id}/cmf-scores), então também
//   não vê o futuro. "Só CMF" ordena apenas pela média prevista; serve de comparação.

export const APPROVAL = 5;
export const ALERT_SHARE = 0.2; // a lista de contato padrão: os 20% de maior escore
const SMOOTH = 8; // peso da taxa do nível acima ao suavizar células com poucos alunos
const MIN_TRAIN = 100; // observações com desfecho conhecido exigidas antes de dar escore

// ---------------------------------------------------------------- Semestres

const SEM_RE = /^(\d{4})\.([12])$/;
export const semIdx = (s) => { const m = SEM_RE.exec(s); return m ? Number(m[1]) * 2 + Number(m[2]) - 1 : NaN; };
export const semOf = (i) => `${Math.floor(i / 2)}.${(i % 2) + 1}`;
export const nextSem = (s) => semOf(semIdx(s) + 1);
export const prevSem = (s) => semOf(semIdx(s) - 1);

// ---------------------------------------------------------------- Categorias

export const APPROVAL_BUCKETS = [
  { key: 'none', label: 'nenhuma aprovação' },
  { key: 'less', label: 'aprovou menos da metade' },
  { key: 'part', label: 'aprovou parte' },
  { key: 'all', label: 'aprovou tudo' },
];
const approvalBucket = (share) => (share === 0 ? 'none' : share < 0.5 ? 'less' : share < 1 ? 'part' : 'all');

export const STAGES = [
  { key: 'y1', label: '1º ano (1º–2º sem.)', test: (n) => n <= 2 },
  { key: 'mid', label: '3º ao 8º sem.', test: (n) => n >= 3 && n <= 8 },
  { key: 'late', label: '9º sem. ou mais', test: (n) => n >= 9 },
];
const stageOf = (n) => STAGES.find((s) => s.test(n)).key;

export const PATTERNS = [
  { key: 'persistente', label: 'persistente', hint: 'menos da metade aprovada neste e no semestre anterior' },
  { key: 'queda', label: 'queda recente', hint: 'aprovava a maior parte e neste semestre aprovou menos da metade' },
  { key: 'piora', label: 'em piora', hint: 'aprovação caiu 20 pontos ou mais em relação ao semestre anterior' },
  { key: 'semHistorico', label: 'sem histórico', hint: 'primeiro semestre com notas no curso' },
  { key: 'retorno', label: 'voltou de interrupção', hint: 'ficou ao menos um semestre sem notas antes deste' },
  { key: 'estavel', label: 'estável', hint: 'sem queda relevante de aprovação' },
];
export const patternLabel = (k) => PATTERNS.find((p) => p.key === k)?.label || k;

// Faixas da média prevista pelo CMF nas disciplinas ainda não aprovadas.
export const CMF_BANDS = [
  { key: 'c1', label: 'CMF prevê média abaixo de 5', test: (v) => v < 5 },
  { key: 'c2', label: 'CMF prevê média de 5 a 6,4', test: (v) => v < 6.5 },
  { key: 'c3', label: 'CMF prevê média de 6,5 ou mais', test: () => true },
];
const cmfBandOf = (v) => (v === null || v === undefined ? null : CMF_BANDS.find((b) => b.test(v)).key);

export const METHODS = [
  { key: 'base', label: 'Histórico do curso', short: 'histórico' },
  { key: 'cmf', label: 'Histórico + CMF', short: 'histórico + CMF' },
  { key: 'cmfOnly', label: 'Só CMF', short: 'só CMF' },
];

export const BANDS = [
  { key: 'muitoAlto', label: 'muito alto', upTo: 0.1 },
  { key: 'alto', label: 'alto', upTo: ALERT_SHARE },
  { key: 'moderado', label: 'moderado', upTo: 0.5 },
  { key: 'baixo', label: 'baixo', upTo: 1 },
];

// ---------------------------------------------------------------- Preparação

/**
 * Converte a resposta da API em alunos com termos ordenados e observações
 * (aluno × semestre cursado) já com as características e o desfecho.
 */
export function prepare(data) {
  const disciplines = data.disciplines || [];
  const students = (data.students || []).map((s) => {
    const terms = Object.entries(s.terms || {})
      .filter(([sem]) => SEM_RE.test(sem))
      .map(([sem, grades]) => {
        const a = grades.filter(([, g]) => g >= APPROVAL).length;
        return {
          sem, idx: semIdx(sem), grades,
          n: grades.length, a, share: grades.length ? a / grades.length : 0,
          sum: grades.reduce((t, [, g]) => t + g, 0),
        };
      })
      .filter((t) => t.n > 0)
      .sort((x, y) => x.idx - y.idx);
    return { cod: String(s.cod), terms };
  }).filter((s) => s.terms.length);

  // Semestres observados e quantos alunos cursaram cada um.
  const active = new Map();
  students.forEach((s) => s.terms.forEach((t) => active.set(t.idx, (active.get(t.idx) || 0) + 1)));
  const lastIdx = Math.max(...active.keys());
  const peak = Math.max(...active.values());
  // Semestres com poucas notas (registros antigos e esparsos) não entram na análise.
  const semesters = [...active.entries()].filter(([, n]) => n >= Math.max(10, peak * 0.1))
    .map(([i]) => i).sort((a, b) => a - b).map(semOf);

  // Limite de provável conclusão: 85% do percentil 95 de aprovações distintas.
  const approvedTotals = students.map((s) => distinctApproved(s, Infinity)).sort((a, b) => a - b);
  const p95 = approvedTotals[Math.floor(approvedTotals.length * 0.95)] || 0;
  const concludeAt = p95 >= 15 ? Math.round(p95 * 0.85) : Infinity;

  const obs = [];
  students.forEach((s) => {
    s.first = s.terms[0].sem;
    s.firstIdx = s.terms[0].idx;
    s.lastIdx = s.terms[s.terms.length - 1].idx;
    s.byIdx = new Map(s.terms.map((t) => [t.idx, t]));
    let cumN = 0; let cumSum = 0; let streak = 0;
    s.obs = new Map();
    s.terms.forEach((t, i) => {
      const prev = s.terms[i - 1];
      cumN += t.n; cumSum += t.sum;
      const semNum = t.idx - s.firstIdx + 1;
      let pattern;
      if (!prev) pattern = 'semHistorico';
      else if (t.idx - prev.idx > 1) pattern = 'retorno';
      else if (prev.share < 0.5 && t.share < 0.5) pattern = 'persistente';
      else if (prev.share >= 0.5 && t.share < 0.5) pattern = 'queda';
      else if (t.share <= prev.share - 0.2) pattern = 'piora';
      else pattern = 'estavel';
      streak = t.share < 0.5 ? (prev && t.idx - prev.idx === 1 ? streak + 1 : 1) : 0;

      const known = t.idx + 1 <= lastIdx;
      let outcome = null;
      if (known) {
        if (s.byIdx.has(t.idx + 1)) outcome = 'voltou';
        else if (s.lastIdx > t.idx) outcome = 'interrupcao';
        else outcome = distinctApproved(s, t.idx) >= concludeAt ? 'concluiu' : 'saiu';
      }
      const o = {
        student: s, term: t, prev, sem: t.sem, idx: t.idx, semNum, stage: stageOf(semNum),
        bucket: approvalBucket(t.share), pattern, streak,
        mean: cumSum / cumN, prevMean: prev ? (cumSum - t.sum) / (cumN - t.n) : null,
        gap: prev ? t.idx - prev.idx - 1 : 0,
        outcome, exit: outcome === 'saiu' || outcome === 'interrupcao',
      };
      s.obs.set(t.idx, o);
      obs.push(o);
    });
  });

  return { disciplines, students, obs, semesters, lastSem: semOf(lastIdx), lastIdx, concludeAt, hasCmf: false };
}

/**
 * Junta as previsões do CMF (resposta de /api/courses/{id}/cmf-scores) às observações:
 * o.cmf = média prevista nas disciplinas ainda não aprovadas ao fechar o semestre.
 */
export function attachCmf(model, cmf) {
  const bySem = cmf?.semesters || {};
  model.obs.forEach((o) => {
    const v = bySem[o.sem]?.[o.student.cod];
    o.cmf = typeof v === 'number' ? v : null;
    o.cmfBand = cmfBandOf(o.cmf);
  });
  model.hasCmf = true;
  model.cmfMeta = cmf?.meta || null;
}

function distinctApproved(s, uptoIdx) {
  const set = new Set();
  s.terms.forEach((t) => { if (t.idx <= uptoIdx) t.grades.forEach(([d, g]) => { if (g >= APPROVAL) set.add(d); }); });
  return set.size;
}

// ---------------------------------------------------------------- Taxas históricas

/** Taxas de "não voltou" aprendidas só com o que já se sabia ao fechar o semestre S. */
export function ratesAt(model, S) {
  const sIdx = semIdx(S);
  const train = model.obs.filter((o) => o.outcome && o.idx + 1 <= sIdx);
  const count = (keyFn) => {
    const m = new Map();
    train.forEach((o) => {
      const k = keyFn(o);
      if (k === null) return;
      const c = m.get(k) || { n: 0, exits: 0 };
      c.n += 1; if (o.exit) c.exits += 1;
      m.set(k, c);
    });
    return m;
  };
  const global = train.length ? train.filter((o) => o.exit).length / train.length : null;
  return {
    n: train.length, global,
    byBucket: count((o) => o.bucket),
    byStage: count((o) => `${o.bucket}|${o.stage}`),
    byCell: count((o) => `${o.bucket}|${o.stage}|${o.pattern}`),
    byCmf: model.hasCmf ? count((o) => (o.cmfBand ? `${o.bucket}|${o.stage}|${o.pattern}|${o.cmfBand}` : null)) : new Map(),
  };
}

const smooth = (c, prior) => (c ? (c.exits + SMOOTH * prior) / (c.n + SMOOTH) : prior);

/**
 * Escore de um aluno em S. method: 'base' (taxas históricas), 'cmf' (taxas históricas com
 * a faixa do CMF como nível mais fino) ou 'cmfOnly' (só a média prevista pelo CMF).
 */
export function scoreOf(rates, o, method = 'base') {
  if (rates.n < MIN_TRAIN) return null;
  const p1 = smooth(rates.byBucket.get(o.bucket), rates.global);
  const p2 = smooth(rates.byStage.get(`${o.bucket}|${o.stage}`), p1);
  const cell = rates.byCell.get(`${o.bucket}|${o.stage}|${o.pattern}`);
  const base = { value: smooth(cell, p2), n: cell?.n || 0, exits: cell?.exits || 0 };
  if (method === 'cmfOnly') {
    // Menor média prevista = maior risco. Sem previsão, usa a média real acumulada.
    return { value: 1 - (o.cmf ?? o.mean) / 10, n: 0, exits: 0, cmfOnly: true };
  }
  if (method === 'cmf' && o.cmfBand) {
    const c = rates.byCmf.get(`${o.bucket}|${o.stage}|${o.pattern}|${o.cmfBand}`);
    return { value: smooth(c, base.value), n: c?.n || 0, exits: c?.exits || 0, base, withCmf: true };
  }
  return base;
}

// ---------------------------------------------------------------- Análise de um semestre

/**
 * Lista ranqueada dos alunos que cursaram S, com escore, faixa e motivos.
 * Desempate: menor média acumulada primeiro.
 */
export function analyze(model, S, method = 'base') {
  const sIdx = semIdx(S);
  const rates = ratesAt(model, S);
  const rows = model.obs.filter((o) => o.idx === sIdx).map((o) => ({ ...o, method, score: scoreOf(rates, o, method) }));
  const scored = rows.filter((r) => r.score);
  scored.sort((a, b) => b.score.value - a.score.value || a.mean - b.mean || a.student.cod.localeCompare(b.student.cod));
  scored.forEach((r, i) => {
    r.rank = i + 1;
    r.band = BANDS.find((b) => i < Math.ceil(scored.length * b.upTo)).key;
    r.alert = i < Math.ceil(scored.length * ALERT_SHARE);
  });
  rows.forEach((r) => { r.reasons = reasonsOf(r); });
  return {
    sem: S, next: nextSem(S), method, rates, rows: scored, unscored: rows.filter((r) => !r.score),
    outcomeKnown: sIdx + 1 <= model.lastIdx,
    alertCount: scored.filter((r) => r.alert).length,
  };
}

const pct = (x) => `${Math.round(x * 100)}%`;
const num1 = (x) => x.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function reasonsOf(r) {
  const t = r.term;
  const out = [];
  const before = r.prev ? ` (antes ${pct(r.prev.share)})` : '';
  if (t.n === 1) out.push(`${t.a ? 'Aprovou' : 'Não aprovou'} a única disciplina cursada${before}`);
  else if (t.a === 0) out.push(`Não aprovou nenhuma das ${t.n} disciplinas${before}`);
  else if (t.a < t.n) out.push(`Aprovou ${t.a} de ${t.n} disciplinas${before}`);
  else out.push(`Aprovou todas as ${t.n} disciplinas${before}`);
  if (r.streak >= 2) out.push(`${r.streak}º semestre seguido com menos da metade aprovada`);
  if (r.gap) out.push(`voltou após ${r.gap} semestre(s) sem notas`);
  out.push(`média acumulada ${num1(r.mean)}${r.prevMean !== null ? ` (antes ${num1(r.prevMean)})` : ''}`);
  if (r.method !== 'base' && r.cmf !== null && r.cmf !== undefined) out.push(`CMF prevê média ${num1(r.cmf)} no que falta aprovar`);
  return out;
}

// ---------------------------------------------------------------- Turmas de ingresso

/** Situação de cada turma de ingresso ao fechar S. */
export function cohortsAt(model, analysis) {
  const S = analysis.sem;
  const sIdx = semIdx(S);
  const bandOf = new Map(analysis.rows.map((r) => [r.student.cod, r.band]));
  const groups = new Map();
  model.students.forEach((s) => {
    if (s.firstIdx > sIdx) return;
    let status;
    if (s.byIdx.has(sIdx)) {
      const b = bandOf.get(s.cod);
      status = b === 'muitoAlto' || b === 'alto' ? 'alto' : b === 'moderado' ? 'moderado' : 'baixo';
    } else if (s.lastIdx > sIdx) status = 'interrupcao';
    else {
      // Saiu antes de S: usa o desfecho do último semestre cursado.
      const lastObs = [...s.obs.values()].filter((o) => o.idx < sIdx).pop();
      status = lastObs?.outcome === 'concluiu' ? 'concluiu' : 'saiu';
    }
    const g = groups.get(s.first) || { sem: s.first, total: 0, alto: 0, moderado: 0, baixo: 0, interrupcao: 0, concluiu: 0, saiu: 0 };
    g.total += 1; g[status] += 1;
    groups.set(s.first, g);
  });
  const minSize = 5;
  return [...groups.values()].filter((g) => g.total >= minSize && model.semesters.includes(g.sem))
    .sort((a, b) => semIdx(b.sem) - semIdx(a.sem))
    .map((g) => ({ ...g, semNum: sIdx - semIdx(g.sem) + 1, cursam: g.alto + g.moderado + g.baixo }));
}

/** Para cada faixa de aprovação: quantos estão nela em S e a taxa histórica de saída. */
export function approvalFacts(analysis) {
  return APPROVAL_BUCKETS.map((b) => {
    const c = analysis.rates.byBucket.get(b.key);
    return {
      ...b,
      count: analysis.rows.filter((r) => r.bucket === b.key).length,
      rate: c && c.n ? c.exits / c.n : null,
      n: c?.n || 0,
    };
  });
}

// ---------------------------------------------------------------- Retrospectiva

/**
 * Para cada semestre com desfecho conhecido e taxas disponíveis: quantos não voltaram
 * e quantos deles estavam entre os 20% de maior escore naquele semestre.
 */
export function retrospective(model, method = 'base') {
  return model.semesters.map((S) => {
    const a = analyze(model, S, method);
    if (!a.outcomeKnown || !a.rows.length) return { sem: S, pending: !a.outcomeKnown, analysis: a };
    const exits = a.rows.filter((r) => r.exit);
    const caught = exits.filter((r) => r.alert).length;
    return { sem: S, analysis: a, exits: exits.length, caught, missed: exits.length - caught };
  }).filter((x) => x.pending || x.analysis.rows.length);
}

/** Resumo por padrão de trajetória: os alertados do semestre e o acumulado até ele. */
export function patternTable(retro, S) {
  const upto = retro.filter((x) => !x.pending && semIdx(x.sem) <= semIdx(S));
  const cur = upto.find((x) => x.sem === S);
  return PATTERNS.map((p) => {
    const tally = (rows) => {
      const al = rows.filter((r) => r.alert && r.pattern === p.key);
      return { alerted: al.length, exits: al.filter((r) => r.exit).length };
    };
    const now = cur ? tally(cur.analysis.rows) : { alerted: 0, exits: 0 };
    const all = upto.reduce((acc, x) => { const t = tally(x.analysis.rows); acc.alerted += t.alerted; acc.exits += t.exits; return acc; }, { alerted: 0, exits: 0 });
    return { ...p, now, all };
  }).filter((r) => r.now.alerted || r.all.alerted);
}
