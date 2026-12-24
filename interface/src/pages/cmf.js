// Previsão de notas pelo CMF do backend (cmf_model.coupled_matrix_completion_bcd3, via
// cmf_passo2.py): configuração do modelo e dos dados de ingresso, treino com gravação dos
// fatores, previsão de um aluno por semestre do curso e análise de uma turma.
// A tela fala com gestores: termos do modelo (fatores X e H, hiperparâmetros, Cod_Pessoa,
// códigos de cenário) ficam em "Detalhes técnicos".
import { api, CMF_SCENARIOS, scenarioLabel } from '../api.js';
import { gradeBarChart } from '../charts.js';
import { cmfConfig } from '../course-data.js';
import {
  h, pageHeader, card, field, select, button, alert, emptyState, linkButton, runLongTask, toast,
  confirmDialog, gradeBadge, fmtGrade, fmtInt, courseShort, setChildren, techDetails, loading
} from '../ui.js';

const FACTORS_MISSING = /Fatores latentes não encontrados/i;

export async function render({ course, query = {}, onCleanup }) {
  const header = pageHeader('Previsão de notas (CMF)',
    'Estima as notas de cada aluno nas disciplinas de um semestre do curso, a partir das notas já lançadas e dos dados de ingresso (ENEM, cota). Use para antecipar as disciplinas que pedem atenção de um aluno ou de uma turma.');
  if (!course) {
    return h('div', { class: 'page' }, header,
      emptyState('Nenhum curso com histórico', 'A previsão aprende com as notas do curso. Importe um histórico primeiro.',
        linkButton('Importar histórico', '#/importacoes', { variant: 'primary', iconName: 'upload' })));
  }
  const courseName = `${course.code} · ${courseShort(course)}`;
  let chart = null;
  onCleanup(() => chart?.destroy());

  // Erro de "fatores não gravados": diz o que fazer e leva ao botão de treino (passo 2).
  let trainBtn;
  const trainHint = (err) => (FACTORS_MISSING.test(err.message)
    ? h('div', { class: 'stack', style: 'gap:8px' },
      h('p', {}, 'Este curso ainda não tem um modelo treinado com a configuração atual. Treine no passo 2, acima.'),
      button('Ir para o passo 2', { variant: 'secondary', size: 'sm', onClick: () => { trainBtn.scrollIntoView({ block: 'center' }); trainBtn.focus({ preventScroll: true }); } }))
    : null);
  const failure = (title, err) => alert('error', title, [
    trainHint(err) || h('p', {}, err.message),
    trainHint(err) ? techDetails(h('p', {}, err.message)) : null]);

  // ---------------------------------------------------------------- Passo 1: configuração
  const cfg = cmfConfig.get();
  const modelSel = select([], {});
  const scenarioSel = select(CMF_SCENARIOS, { value: cfg.scenario });
  const hpBox = h('p', {});
  let modelList = [];
  const modelName = (id) => {
    const m = modelList.find((x) => String(x.id) === String(id));
    return m ? m.name : `modelo nº ${id}`;
  };
  const showHp = () => {
    const m = modelList.find((x) => String(x.id) === modelSel.value);
    const hp = (m?.hyperparameters || []).map((p) => `${p.name}=${p.default_value}`).join(' · ');
    hpBox.textContent = !m ? 'Nenhum modelo cadastrado com esse número.'
      : hp ? `Hiperparâmetros do modelo nº ${m.id}: ${hp}.` : 'Modelo sem hiperparâmetros: o backend usa F=8, lambd=0,5, lr=0,001, max_iter=100.';
  };
  try {
    modelList = await api.listModels();
  } catch { /* lista indisponível: a tela mostra só o número salvo */ }
  const options = modelList.map((m) => ({ value: String(m.id), label: `${m.name} (nº ${m.id})` }));
  if (!options.some((o) => o.value === cfg.modelId)) options.unshift({ value: cfg.modelId, label: `Modelo nº ${cfg.modelId}` });
  options.forEach((o) => modelSel.append(h('option', { value: o.value }, o.label)));
  modelSel.value = cfg.modelId;
  showHp();

  // Mostra se a escolha na tela difere da que o escore do acompanhamento usa hoje.
  const inUse = h('p', { class: 'muted small' });
  const pending = h('p', { class: 'cmf-pending small', role: 'status' });
  const saveBtn = button('Usar no escore do acompanhamento', { variant: 'secondary', size: 'sm' });
  const syncState = () => {
    const saved = cmfConfig.get();
    inUse.textContent = `O escore "Histórico + CMF" usa hoje: ${modelName(saved.modelId)}, dados de ingresso ${scenarioLabel(saved.scenario)}.`;
    const differs = saved.modelId !== modelSel.value || saved.scenario !== scenarioSel.value;
    pending.textContent = differs ? 'A escolha acima ainda não está no escore do acompanhamento. O treino do passo 2 já usa esta escolha.' : '';
    saveBtn.disabled = !differs;
  };
  const scenarioCode = h('code', {}, scenarioSel.value);
  modelSel.addEventListener('change', () => { showHp(); syncState(); });
  scenarioSel.addEventListener('change', () => { scenarioCode.textContent = scenarioSel.value; syncState(); });
  saveBtn.addEventListener('click', () => {
    cmfConfig.set({ modelId: modelSel.value, scenario: scenarioSel.value });
    syncState();
    toast('O escore "Histórico + CMF" será recalculado com esta configuração.');
  });
  syncState();

  const configCard = card('Escolher o modelo', h('div', { class: 'stack' },
    h('div', { class: 'grid-2' },
      field({ label: 'Modelo', id: 'cmf-model', input: modelSel, hint: 'Os modelos são cadastrados na tela Modelos.' }),
      field({ label: 'Dados de ingresso considerados', id: 'cmf-scenario', input: scenarioSel,
        hint: 'Além das notas, o que o modelo usa do perfil do aluno. Quem não tem esses dados entra só com as notas.' })),
    inUse, pending,
    h('div', { class: 'form-actions' }, saveBtn),
    techDetails(hpBox,
      h('p', {}, 'Cenário em código: ', scenarioCode, ' (atributos de ALUNOS e ENEM acoplados às notas). ',
        'Se o treino divergir, reduza lr ou F no cadastro do modelo (tela Modelos).'))), {
    id: 'cmf-config', eyebrow: 'Passo 1 · configuração',
    description: 'Vale para o treino abaixo e, se você aplicar, para o escore "Histórico + CMF" das telas de acompanhamento.',
  });

  // ---------------------------------------------------------------- Passo 2: treino
  const trainResult = h('div', { 'aria-live': 'polite' });
  trainBtn = button('Treinar o modelo deste curso', { variant: 'primary', iconName: 'model' });
  trainBtn.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Treinar o modelo deste curso?',
      message: [
        h('p', {}, 'O modelo de ', h('strong', {}, courseName), ' será recalculado com ', h('strong', {}, modelName(modelSel.value)),
          ` e dados de ingresso ${scenarioLabel(scenarioSel.value)}. O resultado substitui o treino anterior e passa a valer para as previsões desta tela.`),
        h('p', {}, 'Se o treino não der certo, nada muda: o treino anterior é mantido.'),
      ],
      confirmLabel: 'Treinar',
    });
    if (!ok) return;
    trainBtn.disabled = true;
    try {
      const data = await runLongTask(trainResult, { label: 'Treinando o modelo…', hint: 'Leva alguns segundos por curso.' },
        (signal) => api.cmfTrain(course.id, { modelId: modelSel.value, scenario: scenarioSel.value }, signal));
      if (!data) return;
      setChildren(trainResult, alert('success', 'Modelo treinado', [
        h('p', {}, `Aprendeu com ${fmtInt(data.students_persisted)} alunos e ${fmtInt(data.disciplines_persisted)} disciplinas. Já pode prever notas abaixo.`),
        techDetails(h('p', {}, `${data.latent_dim_k} fatores latentes (F), modelo nº ${data.model_id}, cenário ${data.scenario}.`))]));
      toast('Modelo treinado.');
    } catch (err) {
      setChildren(trainResult, alert('error', 'O treino não deu certo', [
        h('p', {}, 'O treino anterior foi mantido. Confira se o curso tem matriz curricular e o censo de alunos importados (tela Importar dados) ou tente outro modelo no passo 1.'),
        techDetails(h('p', {}, err.message))]));
    } finally {
      trainBtn.disabled = false;
    }
  });
  const trainCard = card('Treinar o modelo', h('div', { class: 'stack' },
    h('p', { class: 'muted small' }, 'Curso: ', h('strong', {}, courseName), ' (troque no cabeçalho). ',
      'Treine de novo sempre que importar notas, matriz curricular ou dados de ingresso. Precisa da matriz curricular e do censo de alunos importados.'),
    h('div', { class: 'form-actions' }, trainBtn), trainResult), {
    id: 'cmf-train', eyebrow: 'Passo 2 · uma vez por atualização dos dados',
  });

  // ---------------------------------------------------------------- Semestres do curso
  let filters = { turmas: [], semesters: [], disciplines_by_semester: {} };
  let filtersError = null;
  try {
    filters = await api.cmfReportFilters(course.id);
  } catch (err) {
    filtersError = err;
  }
  const semOptions = (filters.semesters || []).map((s) => ({ value: String(s), label: `${s}º semestre do curso` }));
  const noCurriculum = !semOptions.length
    ? alert('warning', 'Curso sem matriz curricular',
      [h('p', {}, 'A previsão segue os semestres da matriz curricular do curso. Importe a matriz para liberar esta consulta.'),
        filtersError ? techDetails(h('p', {}, filtersError.message)) : null,
        linkButton('Importar a matriz curricular', '#/importacoes', { variant: 'secondary' })])
    : null;

  // ---------------------------------------------------------------- Previsão de um aluno
  const codInput = h('input', { type: 'text', autocomplete: 'off', inputmode: 'numeric', placeholder: 'ex.: 123456', value: query.aluno || '' });
  const targetSel = select(semOptions, { placeholder: 'Escolha o semestre' });
  const optCheck = h('input', { type: 'checkbox', id: 'cmf-opt' });
  const codField = field({ label: 'Código do aluno', id: 'cmf-cod', input: codInput, required: true, hint: 'O mesmo código da Lista de contato e do Histórico de notas.' });
  const targetField = field({ label: 'Semestre do curso a prever', id: 'cmf-target', input: targetSel, required: true, hint: 'Etapa da matriz curricular (1º, 2º…), não o semestre do calendário.' });
  const predictBtn = button('Prever notas', { type: 'submit', variant: 'primary', iconName: 'simulate', disabled: !semOptions.length });
  const predictResult = h('div', { class: 'stack', style: 'gap:10px', 'aria-live': 'polite' });
  const predictForm = h('form', { class: 'stack', novalidate: true },
    h('div', { class: 'grid-2' }, codField, targetField),
    h('label', { class: 'check' }, optCheck, 'Incluir disciplinas optativas'),
    h('div', { class: 'form-actions' }, predictBtn), predictResult);
  predictForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cod = codInput.value.trim();
    codField.setError(cod ? '' : 'Informe o código do aluno.');
    targetField.setError(targetSel.value ? '' : 'Escolha o semestre do curso.');
    if (!cod) { codInput.focus(); return; }
    if (!targetSel.value) { targetSel.focus(); return; }
    predictBtn.disabled = true;
    setChildren(predictResult, loading('Calculando a previsão…'));
    try {
      const data = await api.cmfPredictSemester(course.id, cod, Number(targetSel.value), optCheck.checked);
      const rows = [...data.predictions].sort((a, b) => a.nota_predita - b.nota_predita);
      const avg = rows.reduce((s, r) => s + r.nota_predita, 0) / (rows.length || 1);
      const below = rows.filter((r) => r.nota_predita < 5).length;
      setChildren(predictResult,
        h('p', {}, `Aluno ${data.cod_pessoa}, ${data.semestre_alvo}º semestre do curso: média prevista `, h('strong', {}, fmtGrade(avg)),
          ` em ${rows.length} disciplina(s)`, below ? [', ', h('strong', {}, String(below)), ' com nota prevista abaixo de 5.'] : '.'),
        h('p', { class: 'muted small' }, 'Da menor para a maior nota prevista: as primeiras linhas são as que pedem mais atenção. É uma estimativa, não um resultado.'),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Notas previstas, da menor para a maior'),
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Disciplina'), h('th', { scope: 'col' }, 'Optativa'),
            h('th', { scope: 'col', class: 'num' }, 'Nota prevista'))),
          h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, r.disciplina), h('td', {}, r.optativa),
            h('td', { class: 'num' }, gradeBadge(r.nota_predita))))))));
    } catch (err) {
      setChildren(predictResult, failure('Não foi possível prever', err));
    } finally {
      predictBtn.disabled = false;
    }
  });
  const predictCard = card('Prever as notas de um aluno', predictForm, {
    id: 'cmf-predict', eyebrow: 'Consulta',
    description: 'Nota prevista em cada disciplina do semestre escolhido, com o modelo treinado no passo 2.',
  });

  // ---------------------------------------------------------------- Análise da turma
  const turmaSel = select((filters.turmas || []).map((t) => ({ value: t, label: t })), { placeholder: 'Todas as turmas' });
  const upToSel = select(semOptions, { placeholder: 'Todos os semestres' });
  const discSel = select([], { placeholder: 'Todas as disciplinas' });
  const studentInput = h('input', { type: 'text', autocomplete: 'off', placeholder: 'código ou matrícula' });
  const discField = field({ label: 'Disciplina', id: 'cmf-disc', input: discSel, hint: 'Escolha antes o semestre.' });
  const fillDisciplines = () => {
    discSel.replaceChildren(h('option', { value: '' }, 'Todas as disciplinas'));
    (filters.disciplines_by_semester?.[upToSel.value] || [])
      .forEach((d) => discSel.append(h('option', { value: d.descricao }, d.descricao)));
    discSel.disabled = !upToSel.value;
    const hint = discField.querySelector('.hint');
    if (hint) hint.hidden = Boolean(upToSel.value);
  };
  upToSel.addEventListener('change', fillDisciplines);
  fillDisciplines();
  const analyzeBtn = button('Analisar', { type: 'submit', variant: 'primary', iconName: 'history', disabled: !semOptions.length });
  const analyzeResult = h('div', { class: 'results', 'aria-live': 'polite' });
  const analyzeForm = h('form', { class: 'stack', novalidate: true },
    h('div', { class: 'filters' },
      field({ label: 'Turma (semestre de ingresso)', id: 'cmf-turma', input: turmaSel }),
      field({ label: 'Até o semestre do curso', id: 'cmf-upto', input: upToSel, hint: 'A previsão é para o semestre seguinte.' }),
      discField,
      field({ label: 'Aluno (opcional)', id: 'cmf-student', input: studentInput })),
    h('div', { class: 'form-actions' }, analyzeBtn));
  analyzeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    analyzeBtn.disabled = true;
    chart?.destroy(); chart = null;
    setChildren(analyzeResult, loading('Analisando a turma…'));
    try {
      const data = await api.cmfReportAnalyze({
        course_id: course.id, turma: turmaSel.value, max_semester: upToSel.value,
        discipline_name: discSel.value, student_query: studentInput.value.trim(),
      });
      renderAnalysis(data);
    } catch (err) {
      setChildren(analyzeResult, failure('Não foi possível analisar', err));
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
        h('tbody', {}, labels.map((l, i) => h('tr', {}, h('td', {}, i === labels.length - 1 && hasPred ? `${l} (prevista)` : l),
          h('td', { class: 'num' }, fmtGrade(real[i] ?? pred[i])))))));
    setChildren(analyzeResult,
      h('div', { class: 'stats compact' },
        stat('Alunos analisados', fmtInt(data.students_count)),
        stat(hasPred ? `Média prevista · ${data.next_semester_label}` : 'Semestre seguinte', hasPred ? fmtGrade(data.next_semester_pred) : '—')),
      hasPred ? null : alert('info', 'Sem previsão para o semestre seguinte', 'O modelo treinado não cobre as disciplinas do semestre após o último analisado. Treine de novo (passo 2) depois de importar a matriz completa.'),
      card('Média por semestre do curso', [h('div', { class: 'chart-box' }, canvas), table,
        techDetails(h('p', {}, `${data.latent_dim} fatores latentes. A última barra é X médio dos alunos filtrados × H das disciplinas do semestre seguinte.`))], {
        id: 'cmf-chart', description: 'Semestres na ordem da matriz curricular. A última barra, em outra cor, é a média que o modelo prevê.',
      }));
    requestAnimationFrame(() => {
      chart = gradeBarChart(canvas, {
        labels,
        series: [
          { label: 'Média real', data: real, color: '--series-1' },
          ...(hasPred ? [{ label: 'Média prevista', data: pred, color: '--series-2' }] : []),
        ],
        xTitle: 'Semestre do curso', yTitle: 'Nota média',
      });
    });
  }

  const analyzeCard = card('Analisar uma turma', [analyzeForm, analyzeResult], {
    id: 'cmf-analyze', eyebrow: 'Consulta',
    description: 'Médias reais da turma em cada semestre do curso e a média que o modelo prevê para o semestre seguinte.',
  });

  const page = h('div', { class: 'page' }, header, configCard, trainCard, noCurriculum, predictCard, analyzeCard);
  // Vindo da Lista de contato (?aluno=): leva direto à previsão desse aluno.
  if (query.aluno) {
    requestAnimationFrame(() => {
      predictCard.scrollIntoView({ block: 'start' });
      (semOptions.length ? targetSel : codInput).focus({ preventScroll: true });
    });
  }
  return page;
}

function stat(label, value) {
  return h('div', { class: 'stat' }, h('div', { class: 'stat-body' },
    h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label' }, label)));
}
