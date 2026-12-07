import { api } from '../api.js';
import { gradeBarChart } from '../charts.js';
import { h, pageHeader, card, field, button, alert, emptyState, runLongTask, gradeBadge, fmtGrade, toast, setChildren } from '../ui.js';

const SEMESTER_RE = /^\d{4}\.[12]$/;

export async function render({ onCleanup, query }) {
  // A lista de contato abre esta tela com ?aluno=&sem= preenchidos (não dispara: leva ~30 s).
  const student = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: 'ex.: 123456', value: query.aluno || '' });
  const semester = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'ex.: 2021.1', maxlength: '6', value: SEMESTER_RE.test(query.sem || '') ? query.sem : '' });
  const fStu = field({ label: 'Código do aluno (Cod_Pessoa)', id: 'v-stu', input: student, required: true,
    hint: h('span', {}, 'Encontre códigos em ', h('a', { href: '#/historico', class: 'link' }, 'Histórico de notas'), '.') });
  const fSem = field({ label: 'Semestre a ocultar', id: 'v-sem', input: semester, required: true, hint: 'As notas deste semestre ficam escondidas do modelo e depois são comparadas com a previsão.' });

  const submit = button('Comparar real × previsto', { type: 'submit', variant: 'primary', iconName: 'validate' });
  const form = h('form', { class: 'stack', novalidate: true }, fStu, fSem, h('div', { class: 'form-actions' }, submit));
  const results = h('div', { class: 'results' },
    emptyState('O comparativo aparecerá aqui', 'Use um aluno e um semestre que já existam no histórico importado.'));

  let chart = null;
  onCleanup(() => chart?.destroy());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = student.value.trim();
    const sem = semester.value.trim();
    // O backend recebe student_id como inteiro e compara com Cod_Pessoa em texto.
    fStu.setError(!code ? 'Informe o código do aluno.' : !/^\d+$/.test(code) ? 'O código deve conter apenas números.' : /^0\d/.test(code) ? 'Códigos com zero à esquerda ainda não são suportados pelo backend.' : '');
    fSem.setError(!sem ? 'Informe o semestre.' : !SEMESTER_RE.test(sem) ? 'Use o formato AAAA.S, por exemplo 2021.1.' : '');
    if (student.getAttribute('aria-invalid') === 'true') return student.focus();
    if (semester.getAttribute('aria-invalid') === 'true') return semester.focus();

    submit.disabled = true;
    chart?.destroy(); chart = null;
    try {
      const data = await runLongTask(results, {
        label: 'Ocultando as notas e treinando o modelo…',
        hint: 'O modelo CMF é re-treinado a cada comparação; pode levar até 1 minuto.',
      }, (signal) => api.predictCompare(Number(code), sem, signal));
      if (data) renderResult(data, code, sem);
    } catch (err) {
      setChildren(results, alert('error', 'Não foi possível comparar', err.message));
    } finally {
      submit.disabled = false;
    }
  });

  function renderResult(data, code, sem) {
    const n = data.labels.length;
    const errs = data.labels.map((_, i) => data.predicted[i] - data.real[i]);
    const mae = errs.reduce((s, e) => s + Math.abs(e), 0) / n;
    const rmse = Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / n);
    // Acerto de situação: previsão e nota real do mesmo lado do corte de aprovação (7).
    const hits = data.labels.filter((_, i) => (data.real[i] >= 7) === (data.predicted[i] >= 7)).length;

    const canvas = h('canvas', { role: 'img', 'aria-label': `Notas reais e previstas do aluno ${code} em ${sem}. Detalhes na tabela abaixo.` });
    const tbody = h('tbody', {}, data.labels.map((lbl, i) => {
      const diff = errs[i];
      return h('tr', {},
        h('td', {}, lbl),
        h('td', { class: 'num' }, gradeBadge(data.real[i])),
        h('td', { class: 'num' }, gradeBadge(data.predicted[i])),
        h('td', { class: `num ${Math.abs(diff) >= 2 ? 'text-bad' : ''}` }, `${diff > 0 ? '+' : diff < 0 ? '−' : ''}${fmtGrade(Math.abs(diff))}`));
    }));

    const metric = (value, label, hint) => h('div', { class: 'stat' }, h('span', { class: 'stat-body' },
      h('span', { class: 'stat-value' }, value), h('span', { class: 'stat-label' }, label), hint && h('span', { class: 'muted small' }, hint)));

    setChildren(results, 
      h('div', { class: 'stats compact' },
        metric(fmtGrade(mae), 'Erro médio absoluto (MAE)', 'em pontos de nota'),
        metric(fmtGrade(rmse), 'RMSE', 'penaliza erros grandes'),
        metric(`${hits}/${n}`, 'Situação acertada', 'aprovado (≥ 7) ou não'),
      ),
      card(`Aluno ${code} · ${sem}`, [
        h('div', { class: 'chart-box' }, canvas),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
          h('caption', { class: 'sr-only' }, 'Comparativo entre nota real e prevista por disciplina'),
          h('thead', {}, h('tr', {},
            h('th', { scope: 'col' }, 'Disciplina'), h('th', { scope: 'col', class: 'num' }, 'Real'),
            h('th', { scope: 'col', class: 'num' }, 'Prevista'), h('th', { scope: 'col', class: 'num' }, 'Diferença'))),
          tbody)),
      ], { id: 'cmp', description: 'Diferenças de 2 pontos ou mais aparecem destacadas.' }),
    );
    requestAnimationFrame(() => {
      chart = gradeBarChart(canvas, {
        labels: data.labels,
        series: [
          { label: 'Nota real', data: data.real, color: '--series-1' },
          { label: 'Nota prevista', data: data.predicted, color: '--series-2' },
        ],
      });
    });
    toast('Comparação concluída.');
  }

  return h('div', { class: 'page' },
    pageHeader('Validar modelo', 'Teste o modelo com o passado: esconda as notas de um semestre e compare com o que ele prevê.'),
    h('div', { class: 'split' }, card('Parâmetros do teste', form, { id: 'val-form', description: 'Modelo utilizado: CMF (padrão do backend).' }),
      h('div', { class: 'split-results' }, results)));
}
