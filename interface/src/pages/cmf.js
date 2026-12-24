// CMF do backend (cmf_model.coupled_matrix_completion_bcd3, via cmf_passo2.py):
// configuração do modelo e do cenário de contexto, treino com gravação dos fatores,
// previsão de um aluno por semestre do curso e análise de uma turma.
import { api, CMF_SCENARIOS } from '../api.js';
import { gradeBarChart } from '../charts.js';
import { cmfConfig } from '../course-data.js';
import {
  h, pageHeader, card, field, select, button, alert, emptyState, linkButton, runLongTask, toast,
  confirmDialog, gradeBadge, fmtGrade, fmtInt, courseShort, setChildren
} from '../ui.js';

const FACTORS_MISSING = /Fatores latentes não encontrados/i;
const trainHint = (err) => (FACTORS_MISSING.test(err.message)
  ? 'Treine e grave os fatores deste curso no quadro "Treinar e gravar fatores" acima.'
  : null);

export async function render({ course, onCleanup }) {
  const header = pageHeader('CMF',
    'Modelo de completação de matrizes acoplada (notas + contexto do aluno) do backend: treine, preveja um aluno e analise uma turma.');
  if (!course) {
    return h('div', { class: 'page' }, header,
      emptyState('Nenhum curso com histórico', 'O CMF é treinado com as notas do curso. Importe um histórico primeiro.',
        linkButton('Importar histórico', '#/importacoes', { variant: 'primary', iconName: 'upload' })));
  }
  const courseName = `${course.code} · ${courseShort(course)}`;
  let chart = null;
  onCleanup(() => chart?.destroy());

  // ---------------------------------------------------------------- Configuração
  const cfg = cmfConfig.get();
  const modelSel = select([], {});
  const scenarioSel = select(CMF_SCENARIOS, { value: cfg.scenario });
  const hpBox = h('div', { class: 'muted small' });
  let modelList = [];
  const modelHint = (m) => {
    if (!m) return 'Nenhum modelo cadastrado com esse número.';
    const hp = (m.hyperparameters || []).map((p) => `${p.name}=${p.default_value}`).join(' · ');
    return hp ? `Hiperparâmetros: ${hp}` : 'Modelo sem hiperparâmetros: o backend usa F=8, lambd=0,5, lr=0,001, max_iter=100.';
  };
  const showHp = () => { hpBox.textContent = modelHint(modelList.find((m) => String(m.id) === modelSel.value)); };
  modelSel.addEventListener('change', showHp);
  try {
    modelList = await api.listModels();
  } catch { /* lista indisponível: a tela mostra só o número salvo */ }
  const options = modelList.map((m) => ({ value: String(m.id), label: `${m.name} (nº ${m.id})` }));
  if (!options.some((o) => o.value === cfg.modelId)) options.unshift({ value: cfg.modelId, label: `Modelo nº ${cfg.modelId}` });
  options.forEach((o) => modelSel.append(h('option', { value: o.value }, o.label)));
  modelSel.value = cfg.modelId;
  showHp();

  const saveBtn = button('Usar no escore do acompanhamento', { variant: 'secondary', size: 'sm' });
  saveBtn.addEventListener('click', () => {
    cmfConfig.set({ modelId: modelSel.value, scenario: scenarioSel.value });
    const desc = configCard.querySelector('.card-head .muted');
    if (desc) desc.textContent = `Escore do acompanhamento hoje: modelo nº ${modelSel.value}, cenário ${scenarioSel.value}.`;
    toast('O escore "Histórico + CMF" será recalculado com esta configuração.');
  });
  const configCard = card('Configuração', h('div', { class: 'stack' },
    h('div', { class: 'grid-2' },
      field({ label: 'Modelo (hiperparâmetros)', id: 'cmf-model', input: modelSel }),
      field({ label: 'Cenário de contexto do aluno', id: 'cmf-scenario', input: scenarioSel,
        hint: 'Atributos de ALUNOS e ENEM acoplados às notas. Alunos sem contexto entram só com as notas.' })),
    hpBox,
    h('p', { class: 'muted small' },
      'O treino abaixo usa esta configuração. Para o escore "Histórico + CMF" das abas de acompanhamento usar a mesma, clique no botão ao lado. ',
      'Se o treino divergir, reduza lr ou F no cadastro do modelo (tela Modelos).'),
    h('div', { class: 'form-actions' }, saveBtn)), {
    id: 'cmf-config', description: `Escore do acompanhamento hoje: modelo nº ${cfg.modelId}, cenário ${cfg.scenario}.`,
  });

  // ---------------------------------------------------------------- Treino
  const trainResult = h('div', { 'aria-live': 'polite' });
  const trainBtn = button('Treinar e gravar fatores', { variant: 'primary', iconName: 'model' });
  trainBtn.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Treinar o CMF deste curso?',
      message: [
        h('p', {}, 'Os fatores de alunos e disciplinas de ', h('strong', {}, courseName),
          ' serão recalculados e substituirão os gravados. A previsão e a análise abaixo passam a usá-los.'),
        h('p', {}, 'Se o treino não convergir, nada é gravado e os fatores atuais são mantidos.'),
      ],
      confirmLabel: 'Treinar',
    });
    if (!ok) return;
    trainBtn.disabled = true;
    try {
      const data = await runLongTask(trainResult, { label: 'Treinando o CMF…', hint: 'Leva alguns segundos por curso.' },
        (signal) => api.cmfTrain(course.id, { modelId: modelSel.value, scenario: scenarioSel.value }, signal));
      if (!data) return;
      setChildren(trainResult, alert('success', 'Fatores gravados', h('ul', {},
        h('li', {}, `${fmtInt(data.students_persisted)} alunos e ${fmtInt(data.disciplines_persisted)} disciplinas`),
        h('li', {}, `${data.latent_dim_k} fatores latentes (F), modelo nº ${data.model_id}, cenário ${data.scenario}`))));
      toast('CMF treinado.');
    } catch (err) {
      setChildren(trainResult, alert('error', 'O treino falhou', err.message));
    } finally {
      trainBtn.disabled = false;
    }
  });
  const trainCard = card('Treinar e gravar fatores', h('div', { class: 'stack' },
    h('p', { class: 'muted small' }, 'Curso: ', h('strong', {}, courseName), ' (troque no cabeçalho). ',
      'Usa as notas das disciplinas da matriz curricular e o contexto dos alunos; exige matriz curricular e ALUNOS importados (tela Importar).'),
    h('div', { class: 'form-actions' }, trainBtn), trainResult), { id: 'cmf-train' });

  // ---------------------------------------------------------------- Filtros do curso
  let filters = { turmas: [], semesters: [], disciplines_by_semester: {} };
  let filtersError = null;
  try {
    filters = await api.cmfReportFilters(course.id);
  } catch (err) {
    filtersError = err;
  }
  const semOptions = (filters.semesters || []).map((s) => ({ value: String(s), label: `${s}º semestre` }));
  const noCurriculum = !semOptions.length
    ? alert('warning', 'Curso sem matriz curricular',
      [h('p', {}, filtersError ? filtersError.message : 'A previsão e a análise seguem os semestres da matriz curricular do curso.'),
        linkButton('Importar a matriz curricular', '#/importacoes', { variant: 'secondary' })])
    : null;

  // ---------------------------------------------------------------- Previsão de um aluno
  const codInput = h('input', { type: 'text', autocomplete: 'off', inputmode: 'numeric', placeholder: 'ex.: 123456' });
  const targetSel = select(semOptions, { placeholder: 'Escolha o semestre' });
  const optCheck = h('input', { type: 'checkbox', id: 'cmf-opt' });
  const codField = field({ label: 'Código do aluno (Cod_Pessoa)', id: 'cmf-cod', input: codInput, required: true });
  const targetField = field({ label: 'Semestre do curso a prever', id: 'cmf-target', input: targetSel, required: true });
  const predictBtn = button('Prever', { type: 'submit', variant: 'primary', iconName: 'simulate', disabled: !semOptions.length });
  const predictResult = h('div', { 'aria-live': 'polite' });
  const predictForm = h('form', { class: 'stack', novalidate: true },
    h('div', { class: 'grid-2' }, codField, targetField),
    h('label', { class: 'check' }, optCheck, 'Incluir optativas'),
    h('div', { class: 'form-actions' }, predictBtn), predictResult);
  predictForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cod = codInput.value.trim();
    codField.setError(cod ? '' : 'Informe o código do aluno.');
    targetField.setError(targetSel.value ? '' : 'Escolha o semestre.');
    if (!cod) { codInput.focus(); return; }
    if (!targetSel.value) { targetSel.focus(); return; }
    predictBtn.disabled = true;
    setChildren(predictResult, h('p', { class: 'muted small', role: 'status' }, 'Calculando…'));
    try {
      const data = await api.cmfPredictSemester(course.id, cod, Number(targetSel.value), optCheck.checked);
      const rows = [...data.predictions].sort((a, b) => a.nota_predita - b.nota_predita);
      const avg = rows.reduce((s, r) => s + r.nota_predita, 0) / (rows.length || 1);
      setChildren(predictResult,
        h('p', {}, `Aluno ${data.cod_pessoa}, ${data.semestre_alvo}º semestre: média prevista `, h('strong', {}, fmtGrade(avg)),
          ` em ${rows.length} disciplina(s).`),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Notas previstas pelo CMF, da menor para a maior'),
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Disciplina'), h('th', { scope: 'col' }, 'Optativa'),
            h('th', { scope: 'col', class: 'num' }, 'Nota prevista'))),
          h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.disciplina), h('td', {}, r.optativa),
            h('td', { class: 'num' }, gradeBadge(r.nota_predita))))))));
    } catch (err) {
      setChildren(predictResult, alert('error', 'Não foi possível prever', [h('p', {}, err.message), trainHint(err)]));
    } finally {
      predictBtn.disabled = false;
    }
  });
  const predictCard = card('Prever um aluno', [noCurriculum, predictForm], {
    id: 'cmf-predict', description: 'Usa os fatores gravados: X do aluno × H das disciplinas do semestre escolhido.',
  });

  // ---------------------------------------------------------------- Análise da turma
  const turmaSel = select((filters.turmas || []).map((t) => ({ value: t, label: t })), { placeholder: 'Todas as turmas' });
  const upToSel = select(semOptions, { placeholder: 'Todos os semestres' });
  const discSel = select([], { placeholder: 'Todas as disciplinas' });
  const studentInput = h('input', { type: 'text', autocomplete: 'off', placeholder: 'Cod_Pessoa ou matrícula (opcional)' });
  const fillDisciplines = () => {
    discSel.replaceChildren(h('option', { value: '' }, 'Todas as disciplinas'));
    (filters.disciplines_by_semester?.[upToSel.value] || [])
      .forEach((d) => discSel.append(h('option', { value: d.descricao }, d.descricao)));
    discSel.disabled = !upToSel.value;
  };
  upToSel.addEventListener('change', fillDisciplines);
  fillDisciplines();
  const analyzeBtn = button('Analisar', { type: 'submit', variant: 'primary', iconName: 'history', disabled: !semOptions.length });
  const analyzeResult = h('div', { class: 'results', 'aria-live': 'polite' });
  const analyzeForm = h('form', { class: 'stack', novalidate: true },
    h('div', { class: 'filters' },
      field({ label: 'Turma (semestre de ingresso)', id: 'cmf-turma', input: turmaSel }),
      field({ label: 'Até o semestre do curso', id: 'cmf-upto', input: upToSel, hint: 'A previsão é para o semestre seguinte.' }),
      field({ label: 'Disciplina', id: 'cmf-disc', input: discSel, hint: 'Escolha antes o semestre.' }),
      field({ label: 'Aluno', id: 'cmf-student', input: studentInput })),
    h('div', { class: 'form-actions' }, analyzeBtn));
  analyzeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    analyzeBtn.disabled = true;
    chart?.destroy(); chart = null;
    setChildren(analyzeResult, h('p', { class: 'muted small', role: 'status' }, 'Calculando…'));
    try {
      const data = await api.cmfReportAnalyze({
        course_id: course.id, turma: turmaSel.value, max_semester: upToSel.value,
        discipline_name: discSel.value, student_query: studentInput.value.trim(),
      });
      renderAnalysis(data);
    } catch (err) {
      setChildren(analyzeResult, alert('error', 'Não foi possível analisar', [h('p', {}, err.message), trainHint(err)]));
    } finally {
      analyzeBtn.disabled = false;
    }
  });

  function renderAnalysis(data) {
    const hasPred = data.next_semester_pred !== null && data.next_semester_pred !== undefined;
    const labels = [...data.semester_labels, ...(hasPred ? [data.next_semester_label] : [])];
    const real = [...data.semester_averages, ...(hasPred ? [null] : [])];
    const pred = [...data.semester_averages.map(() => null), ...(hasPred ? [data.next_semester_pred] : [])];
    const canvas = h('canvas', { role: 'img', 'aria-label': `Média real por semestre${hasPred ? ' e média prevista do semestre seguinte' : ''}. Detalhes na tabela abaixo.` });
    const table = h('details', { class: 'chart-table' }, h('summary', {}, 'Ver os dados do gráfico em tabela'),
      h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Semestre'), h('th', { scope: 'col', class: 'num' }, 'Média'))),
        h('tbody', {}, labels.map((l, i) => h('tr', {}, h('td', {}, l), h('td', { class: 'num' }, fmtGrade(real[i] ?? pred[i])))))));
    setChildren(analyzeResult,
      h('div', { class: 'stats compact' },
        stat('Alunos', fmtInt(data.students_count)),
        stat('Fatores latentes', String(data.latent_dim)),
        stat(hasPred ? data.next_semester_label : 'Semestre seguinte', hasPred ? fmtGrade(data.next_semester_pred) : '—')),
      hasPred ? null : alert('info', 'Sem previsão para o semestre seguinte', 'Não há disciplinas com fatores gravados no semestre após o último analisado.'),
      card('Média por semestre do curso', [h('div', { class: 'chart-box' }, canvas), table], {
        id: 'cmf-chart', description: 'Semestres na ordem da matriz curricular. A última barra é a média prevista pelo CMF (X médio dos alunos × H).',
      }));
    requestAnimationFrame(() => {
      chart = gradeBarChart(canvas, {
        labels,
        series: [
          { label: 'Média real', data: real, color: '--series-1' },
          ...(hasPred ? [{ label: 'Média prevista pelo CMF', data: pred, color: '--series-2' }] : []),
        ],
        xTitle: 'Semestre do curso', yTitle: 'Nota média',
      });
    });
  }

  const analyzeCard = card('Analisar uma turma', [analyzeForm, analyzeResult], {
    id: 'cmf-analyze', description: 'Médias reais dos alunos filtrados e a média que o CMF prevê para o semestre seguinte.',
  });

  return h('div', { class: 'page' }, header, configCard, trainCard, predictCard, analyzeCard);
}

function stat(label, value) {
  return h('div', { class: 'stat' }, h('div', { class: 'stat-body' },
    h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label' }, label)));
}
