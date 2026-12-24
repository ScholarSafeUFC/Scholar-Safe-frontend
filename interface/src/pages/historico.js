import { api } from '../api.js';
import { gradeBarChart } from '../charts.js';
import {
  h, pageHeader, card, field, select, button, alert, emptyState, loading, linkButton,
  gradeBadge, fmtGrade, fmtInt, setChildren
} from '../ui.js';

const API_LIMIT = 100; // /api/history devolve no máximo 100 linhas
const SEMESTER_RE = /^\d{4}\.[12]$/;

export async function render({ onCleanup, course: current, query }) {
  const header = pageHeader('Histórico de notas', 'Consulte as notas importadas do curso escolhido no cabeçalho e a média por semestre.');

  if (!current) {
    return h('div', { class: 'page' }, header,
      emptyState('Nenhum curso com histórico', 'Importe a planilha de notas de um curso para consultar o histórico.',
        linkButton('Importar histórico', '#/importacoes', { variant: 'primary', iconName: 'upload' })));
  }

  // ---------------- Filtros (o curso vem do cabeçalho)
  const course = { value: String(current.id) };
  const discipline = select([], { placeholder: 'Todas as disciplinas' });
  const semester = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'ex.: 2021.1', maxlength: '6' });
  const student = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'ex.: 123456', value: query.aluno || '', 'aria-keyshortcuts': '/', dataset: { shortcut: 'search' } });
  const fDisc = field({ label: 'Disciplina', id: 'f-disc', input: discipline });
  const fSem = field({ label: 'Semestre', id: 'f-sem', input: semester, hint: 'Formato AAAA.S' });
  const fStu = field({ label: 'Código do aluno', id: 'f-stu', input: student });

  async function loadDisciplines() {
    setChildren(discipline, h('option', { value: '' }, 'Carregando…'));
    discipline.disabled = true;
    try {
      const list = await api.disciplines(course.value);
      setChildren(discipline, h('option', { value: '' }, `Todas as disciplinas (${list.length})`),
        ...list.map((d) => h('option', { value: d }, d)));
      discipline.disabled = false;
    } catch (err) {
      setChildren(discipline, h('option', { value: '' }, 'Erro ao carregar disciplinas'));
    }
  }

  const submit = button('Consultar', { type: 'submit', variant: 'primary' });
  const clear = button('Limpar filtros', { variant: 'ghost' });
  const form = h('form', { class: 'filters', novalidate: true, role: 'search', 'aria-label': 'Filtros do histórico' },
    fDisc, fSem, fStu, h('div', { class: 'filters-actions' }, submit, clear));

  // ---------------- Resultados
  const results = h('div', { 'aria-live': 'polite' },
    loading('Consultando histórico…'));
  let chart = null;
  onCleanup(() => chart?.destroy());

  async function search() {
    const sem = semester.value.trim();
    if (sem && !SEMESTER_RE.test(sem)) { fSem.setError('Use o formato AAAA.S, por exemplo 2021.1.'); semester.focus(); return; }
    fSem.setError('');

    const filters = {
      course_id: course.value,
      semester: sem,
      cod_pessoa: student.value.trim(),
      discipline_name: discipline.value,
    };
    submit.disabled = true;
    setChildren(results, loading('Consultando histórico…'));
    chart?.destroy(); chart = null;
    try {
      const [rows, avg] = await Promise.all([api.history(filters), api.avgBySemester(filters)]);
      renderResults(rows, avg, filters);
    } catch (err) {
      setChildren(results, alert('error', 'Não foi possível consultar o histórico', err.message));
    } finally {
      submit.disabled = false;
    }
  }

  function renderResults(rows, avg, filters) {
    if (!rows.length) {
      setChildren(results, emptyState('Nenhuma nota encontrada', 'Tente remover algum filtro ou conferir o semestre e o código do aluno.'));
      return;
    }
    const overall = rows.reduce((s, r) => s + r.grade, 0) / rows.length;
    const below = rows.filter((r) => r.grade < 7).length;

    const summary = h('div', { class: 'stats compact' },
      h('div', { class: 'stat' }, h('span', { class: 'stat-body' }, h('span', { class: 'stat-value' }, fmtInt(rows.length)), h('span', { class: 'stat-label' }, 'notas exibidas'))),
      h('div', { class: 'stat' }, h('span', { class: 'stat-body' }, h('span', { class: 'stat-value' }, fmtGrade(overall)), h('span', { class: 'stat-label' }, 'média das notas exibidas'))),
      h('div', { class: 'stat' }, h('span', { class: 'stat-body' }, h('span', { class: 'stat-value' }, fmtInt(below)), h('span', { class: 'stat-label' }, 'notas abaixo de 7'))),
    );

    const truncated = rows.length >= API_LIMIT
      ? alert('info', `Exibindo as primeiras ${API_LIMIT} notas`, 'A consulta mostra no máximo 100 linhas. Refine os filtros (semestre, disciplina ou aluno) para ver registros específicos. O gráfico de médias considera todas as notas.')
      : null;

    // Gráfico de média por semestre + tabela equivalente (alternativa acessível).
    let chartCard = null;
    if (avg.length) {
      const canvas = h('canvas', { role: 'img', 'aria-label': `Média das notas por semestre: ${avg.map((a) => `${a.semester}: ${fmtGrade(a.avg_grade)}`).join('; ')}` });
      const avgTable = h('details', { class: 'chart-table' }, h('summary', {}, 'Ver os dados do gráfico em tabela'),
        h('table', { class: 'table' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Semestre'), h('th', { scope: 'col', class: 'num' }, 'Média'))),
          h('tbody', {}, avg.map((a) => h('tr', {}, h('td', {}, a.semester), h('td', { class: 'num' }, fmtGrade(a.avg_grade)))))));
      chartCard = card('Média das notas por semestre', [h('div', { class: 'chart-box' }, canvas), avgTable],
        { id: 'avg-chart', description: filters.discipline_name ? `Disciplina: ${filters.discipline_name}` : 'Todas as disciplinas do filtro' });
      requestAnimationFrame(() => {
        chart = gradeBarChart(canvas, {
          labels: avg.map((a) => a.semester),
          series: [{ label: 'Média', data: avg.map((a) => a.avg_grade), color: '--series-1' }],
          xTitle: 'Semestre', yTitle: 'Nota média',
        });
      });
    }

    const table = h('div', { class: 'table-wrap table-scroll', tabindex: '0', 'aria-label': 'Tabela de notas (rolável)' }, h('table', { class: 'table' },
      h('caption', { class: 'sr-only' }, 'Notas do histórico conforme os filtros'),
      h('thead', {}, h('tr', {},
        h('th', { scope: 'col' }, 'Aluno'), h('th', { scope: 'col' }, 'Disciplina'),
        h('th', { scope: 'col' }, 'Semestre'), h('th', { scope: 'col', class: 'num' }, 'Nota'))),
      h('tbody', {}, rows.map((r) => h('tr', {},
        h('td', { class: 'mono' }, r.student_cod_pessoa), h('td', {}, r.discipline_name),
        h('td', {}, r.semester), h('td', { class: 'num' }, gradeBadge(r.grade)))))));

    setChildren(results, summary, truncated, chartCard, card('Notas', table, { id: 'grades', description: 'Verde: ≥ 7 · Amarelo: 4 a 6,9 (avaliação final) · Vermelho: < 4' }));
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); search(); });
  clear.addEventListener('click', () => {
    semester.value = ''; student.value = ''; discipline.value = '';
    fSem.setError('');
    semester.focus();
  });

  // Já consulta o curso do cabeçalho (e o aluno, se veio da lista de contato).
  loadDisciplines().then(search);

  return h('div', { class: 'page' }, header, card(null, form, { cls: 'card-filters' }), results);
}
