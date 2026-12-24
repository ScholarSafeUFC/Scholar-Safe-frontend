// Peças compartilhadas pelas abas de acompanhamento (visão, lista, retrospectiva).
import { h, icon, alert, emptyState, linkButton, techDetails, fmtInt, fmtPct } from './ui.js';
import { BANDS, patternLabel, PATTERNS } from './analytics.js';

/** Estado sem dados: sem curso importado, ou backend sem a rota de trajetórias. */
export function dataGate(ctx, title) {
  const head = h('h1', { class: 'sr-only', tabindex: '-1' }, title);
  if (!ctx.course) {
    return h('div', { class: 'page' }, head,
      emptyState('Nenhum curso com histórico', 'Importe a planilha de notas de um curso para começar o acompanhamento.',
        linkButton('Importar histórico', '#/importacoes', { variant: 'primary', iconName: 'upload' })));
  }
  if (ctx.dataError) {
    const missing = ctx.dataError.status === 404 || ctx.dataError.status === 405;
    return h('div', { class: 'page' }, head,
      missing
        ? alert('warning', 'O acompanhamento ainda não está disponível neste servidor', [
          h('p', {}, 'O servidor do ScholarSafe precisa ser atualizado para mostrar o curso inteiro. Peça à equipe técnica a atualização. Enquanto isso, as telas Histórico de notas, Simular aluno e Validar modelo funcionam normalmente.'),
          techDetails(h('p', {}, 'Falta a rota GET /api/courses/{id}/trajectories (a rota /api/history devolve no máximo 100 notas). Atualize o ScholarSafe-Backend para a versão com frontend_api.py (veja o README).')),
        ])
        : alert('error', 'Não foi possível carregar as notas do curso', [
          h('p', {}, 'Tente recarregar a página. Se o problema continuar, avise a equipe técnica.'),
          techDetails(h('p', {}, ctx.dataError.message)),
        ]));
  }
  return null;
}

export const bandLabel = (k) => BANDS.find((b) => b.key === k)?.label || k;

export function riskBadge(band) {
  return h('span', { class: `risk-badge risk-${band}` }, bandLabel(band));
}

export function patternTag(key, extra) {
  const p = PATTERNS.find((x) => x.key === key);
  return h('span', { class: `ptag ptag-${key}`, title: p?.hint }, patternLabel(key), extra ? ` · ${extra}` : '');
}

export function stageTag(r) {
  const cls = r.semNum <= 2 ? 'stage-new' : r.semNum >= 11 ? 'stage-late' : '';
  const label = r.semNum <= 2 ? `ingressante · ${r.semNum}º sem.` : `${r.semNum}º sem.`;
  return h('span', { class: `stage ${cls}` }, label);
}

export const OUTCOME_LABEL = {
  voltou: 'voltou', interrupcao: 'não voltou (interrupção)', saiu: 'não voltou', concluiu: 'provável conclusão',
};
export function outcomeTag(o) {
  if (!o) return null;
  return h('span', { class: `outcome outcome-${o}` }, OUTCOME_LABEL[o]);
}

// Ícone de cada tom de indicador (reforça o papel; o rótulo em texto continua sendo a fonte do sentido).
const KPI_ICONS = { neutral: 'users', risk: 'alert', exit: 'userMinus', done: 'graduation', info: 'target' };

/** Cartão de indicador: ícone em bloco tonal, valor, rótulo e dica (o tom nunca carrega sentido sozinho). */
export function kpi(value, label, { tone = 'neutral', hint, action } = {}) {
  return h('div', { class: `kpi kpi-${tone}` },
    h('span', { class: 'kpi-icon' }, icon(KPI_ICONS[tone] || 'activity')),
    h('span', { class: 'kpi-value' }, typeof value === 'number' ? fmtInt(value) : value),
    h('span', { class: 'kpi-label' }, label),
    hint && h('span', { class: 'kpi-hint' }, hint),
    action);
}

export const pctOrDash = (x, d = 0) => (x === null || x === undefined || Number.isNaN(x) ? '—' : fmtPct(x, d));

/** Destaque dentro do parágrafo-resumo. */
export const b = (t) => h('strong', {}, t);

/** Parágrafo-resumo: textos e destaques (b) em sequência; listas aninhadas são achatadas. */
export function lead(...parts) {
  return h('div', { class: 'lead' }, icon('info'), h('p', {}, parts));
}

export function definitionsNote(method = 'base') {
  return h('aside', { class: 'defs' },
    h('p', {}, h('strong', {}, 'Risco de não voltar ao curso no semestre seguinte'), ' — não é "risco de abandonar os estudos". Transferência de curso conta como saída.'),
    h('p', {}, 'O escore é a taxa de alunos que, nos semestres anteriores deste curso, estavam na mesma situação (aprovação no semestre, etapa no curso e padrão de trajetória',
      method === 'cmf' ? ' e faixa da média que o CMF prevê nas disciplinas ainda não aprovadas' : '',
      ') e não voltaram. Só entram semestres cujo desfecho já era conhecido. Ordenação válida dentro deste curso e semestre; percentuais não são comparáveis entre cursos.'),
    method === 'cmf' ? h('p', {}, 'O CMF de cada semestre é treinado só com as notas lançadas até ele, então também não usa o futuro. Faixas: média prevista abaixo de 5, de 5 a 6,4 e de 6,5 ou mais.') : null,
    h('p', {}, 'O alerta diz "este aluno está numa situação de risco neste semestre". Não diz que ele vai sair, nem por quê.'));
}
