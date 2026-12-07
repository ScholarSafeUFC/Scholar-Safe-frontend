import { api } from '../api.js';
import {
  h, icon, pageHeader, card, field, select, button, alert, emptyState, linkButton, runLongTask, toast,
  gradeBadge, fmtGrade, fmtPct, courseShort, GRADE_OK, setChildren
} from '../ui.js';

// Faixas de leitura do risco de evasão (apenas interpretação visual da probabilidade).
const RISK_LEVELS = [
  { max: 0.3, key: 'low', label: 'Risco baixo' },
  { max: 0.6, key: 'mid', label: 'Risco moderado' },
  { max: Infinity, key: 'high', label: 'Risco alto' },
];
const riskLevel = (p) => RISK_LEVELS.find((r) => p < r.max);

export async function render({ course: current }) {
  const header = pageHeader('Simular aluno', 'Informe as notas que um aluno já tem e o modelo prevê as demais disciplinas e o risco de evasão.');
  if (!current) {
    return h('div', { class: 'page' }, header,
      emptyState('Nenhum curso com histórico', 'A simulação usa o histórico do curso para treinar o modelo. Importe uma planilha primeiro.',
        linkButton('Importar histórico', '#/importacoes', { variant: 'primary', iconName: 'upload' })));
  }

  let disciplines = [];
  // O curso vem do cabeçalho; o modelo é treinado com o histórico dele.
  const course = { value: String(current.id) };
  const courseInfo = h('p', { class: 'muted small' }, 'Curso: ', h('strong', {}, `${current.code} · ${courseShort(current)}`), ' (troque no cabeçalho). O modelo é treinado com o histórico deste curso.');

  // ---------------- Linhas "disciplina + nota"
  const rows = h('div', { class: 'grade-rows' });
  const rowsHint = h('p', { class: 'muted small' });
  const addBtn = button('Adicionar disciplina', { variant: 'secondary', size: 'sm', iconName: 'plus' });

  const usedDisciplines = () => [...rows.querySelectorAll('select')].map((s) => s.value).filter(Boolean);
  function refreshOptions() {
    const used = usedDisciplines();
    rows.querySelectorAll('select').forEach((s) => {
      [...s.options].forEach((o) => { if (o.value) o.disabled = o.value !== s.value && used.includes(o.value); });
    });
    const n = rows.children.length;
    rowsHint.textContent = n ? `${n} disciplina(s) informada(s). As demais serão previstas.` : 'Adicione ao menos uma disciplina com nota.';
    addBtn.disabled = !disciplines.length || n >= disciplines.length;
  }

  let rowSeq = 0;
  function addRow(focus = true) {
    rowSeq += 1;
    const sel = select(disciplines.map((d) => ({ value: d, label: d })), { placeholder: 'Escolha a disciplina' });
    sel.setAttribute('aria-label', `Disciplina ${rowSeq}`);
    const grade = h('input', { type: 'number', min: '0', max: '10', step: '0.1', inputmode: 'decimal', placeholder: '0 a 10', 'aria-label': `Nota da disciplina ${rowSeq}` });
    const remove = h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': `Remover disciplina ${rowSeq}`, title: 'Remover' }, icon('trash'));
    const row = h('div', { class: 'grade-row' }, sel, grade, remove);
    remove.addEventListener('click', () => { row.remove(); refreshOptions(); addBtn.focus(); });
    sel.addEventListener('change', () => { refreshOptions(); grade.focus(); });
    rows.append(row);
    refreshOptions();
    if (focus) sel.focus();
  }
  addBtn.addEventListener('click', () => addRow());

  async function onCourse() {
    rows.replaceChildren();
    disciplines = [];
    refreshOptions();
    if (!course.value) return;
    rowsHint.textContent = 'Carregando disciplinas…';
    try {
      disciplines = await api.disciplines(course.value);
      addRow(false);
    } catch (err) {
      rowsHint.textContent = `Erro ao carregar disciplinas: ${err.message}`;
    }
  }

  const submit = button('Simular', { type: 'submit', variant: 'primary', iconName: 'simulate' });
  const feedback = h('div', { 'aria-live': 'polite' });
  const form = h('form', { class: 'stack', novalidate: true },
    courseInfo,
    h('fieldset', { class: 'fieldset' },
      h('legend', {}, 'Notas conhecidas do aluno'),
      h('div', { class: 'grade-row grade-row-head', 'aria-hidden': 'true' }, h('span', {}, 'Disciplina'), h('span', {}, 'Nota'), h('span', {})),
      rows, rowsHint, addBtn),
    feedback,
    h('div', { class: 'form-actions' }, submit),
  );

  const results = h('div', { class: 'results' },
    emptyState('O resultado aparecerá aqui', 'Quanto mais notas você informar, mais precisa tende a ser a previsão.'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    feedback.replaceChildren();

    const known = {};
    for (const row of rows.children) {
      const [sel, grade] = row.querySelectorAll('select, input');
      const val = grade.value.trim().replace(',', '.');
      sel.setAttribute('aria-invalid', String(!sel.value));
      const num = Number(val);
      const badGrade = val === '' || Number.isNaN(num) || num < 0 || num > 10;
      grade.setAttribute('aria-invalid', String(badGrade));
      if (!sel.value) { setChildren(feedback, alert('error', 'Escolha a disciplina em todas as linhas (ou remova as vazias).')); sel.focus(); return; }
      if (badGrade) { setChildren(feedback, alert('error', `A nota de "${sel.value}" deve estar entre 0 e 10.`)); grade.focus(); return; }
      known[sel.value] = num;
    }
    if (!Object.keys(known).length) { setChildren(feedback, alert('error', 'Informe ao menos uma disciplina com nota.')); addBtn.focus(); return; }

    submit.disabled = true;
    try {
      const data = await runLongTask(results, {
        label: 'Treinando o modelo e calculando a previsão…',
        hint: 'O backend treina o modelo CMF a cada simulação; isso pode levar até 1 minuto.',
      }, (signal) => api.predictStudent(Number(course.value), known, signal));
      if (data) renderResult(data, known);
    } catch (err) {
      setChildren(results, alert('error', 'Não foi possível simular', err.message));
    } finally {
      submit.disabled = false;
    }
  });

  function renderResult(data, known) {
    const p = data.evasion_probability;
    const lvl = riskLevel(p);
    const entries = Object.entries(data.predicted_grades).sort((a, b) => a[1] - b[1]);
    const atRisk = entries.filter(([, g]) => g < GRADE_OK).length;

    const gauge = h('div', { class: `risk risk-${lvl.key}` },
      h('div', { class: 'risk-meter', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(p * 100)), 'aria-label': 'Probabilidade de evasão' },
        h('span', { style: `width:${Math.max(2, p * 100)}%` })),
      h('div', { class: 'risk-row' },
        h('span', { class: 'risk-value' }, fmtPct(p)),
        h('span', { class: 'risk-label' }, icon(lvl.key === 'low' ? 'check' : 'alert'), lvl.label)),
    );

    const onlyRisk = h('input', { type: 'checkbox', id: 'only-risk' });
    const tbody = h('tbody');
    const fill = () => {
      const list = onlyRisk.checked ? entries.filter(([, g]) => g < GRADE_OK) : entries;
      setChildren(tbody, ...(list.length ? list.map(([name, g]) => h('tr', {},
        h('td', {}, name),
        h('td', { class: 'bar-cell', 'aria-hidden': 'true' }, h('span', { class: 'mini-bar', style: `width:${g * 10}%` })),
        h('td', { class: 'num' }, gradeBadge(g)))) : [h('tr', {}, h('td', { colspan: '3', class: 'muted' }, 'Nenhuma disciplina prevista abaixo de 7.'))]));
    };
    onlyRisk.addEventListener('change', fill);
    fill();

    setChildren(results, 
      h('div', { class: 'grid-2' },
        card('Probabilidade de evasão', [gauge,
          h('p', { class: 'muted small' }, 'Estimada a partir da média prevista. Faixas: baixo < 30%, moderado 30–60%, alto ≥ 60%.')], { id: 'risk' }),
        card('Média prevista', [h('p', { class: 'big-number' }, fmtGrade(data.estimated_average)),
          h('p', { class: 'muted small' }, `${entries.length} disciplinas previstas · ${atRisk} abaixo de 7 · ${Object.keys(known).length} informadas`)], { id: 'avg' }),
      ),
      card('Notas previstas por disciplina', [
        h('label', { class: 'check' }, onlyRisk, 'Mostrar só disciplinas com previsão abaixo de 7'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Notas previstas, da menor para a maior'),
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Disciplina'), h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Barra')), h('th', { scope: 'col', class: 'num' }, 'Nota prevista'))),
          tbody)),
      ], { id: 'pred', description: 'Ordenadas da menor para a maior: as primeiras merecem atenção.' }),
      alert('info', 'Como interpretar', 'A previsão é uma estimativa estatística para apoiar o acompanhamento pedagógico, não uma decisão. Execuções repetidas podem variar um pouco, pois o modelo é re-treinado a cada simulação.'),
    );
    results.querySelector('h2')?.setAttribute('tabindex', '-1');
    results.querySelector('h2')?.focus();
    toast('Simulação concluída.');
  }

  onCourse();

  return h('div', { class: 'page' }, header,
    h('div', { class: 'split' }, card('Dados do aluno', form, { id: 'sim-form' }), h('div', { class: 'split-results' }, results)));
}
