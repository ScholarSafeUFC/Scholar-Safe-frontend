import { api, ACCEPTED_EXTENSIONS } from '../api.js';
import { invalidateCourseData } from '../course-data.js';
import {
  h, icon, pageHeader, card, button, alert, emptyState, dropzone, confirmDialog, toast, runLongTask,
  fmtDate, fmtInt, fmtBytes, invalidateCourses, loadCourses, courseLabel, skeletonRows, setChildren
} from '../ui.js';

export async function render() {
  let selected = null;

  const fileInfo = h('div', { class: 'file-chosen', hidden: true });
  const submit = button('Importar', { type: 'submit', variant: 'primary', iconName: 'upload', disabled: true });
  const result = h('div', { 'aria-live': 'polite' });

  const zone = dropzone({
    id: 'hist-file', accept: ACCEPTED_EXTENSIONS,
    title: 'Arraste a planilha aqui ou clique para escolher',
    subtitle: 'Um arquivo por vez',
    onFiles: ([f]) => { selected = f; showFile(); },
  });

  function showFile() {
    fileInfo.hidden = !selected;
    submit.disabled = !selected;
    if (!selected) return fileInfo.replaceChildren();
    const remove = h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remover ${selected.name}` }, icon('close'));
    remove.addEventListener('click', () => { selected = null; showFile(); zone.querySelector('input').focus(); });
    setChildren(fileInfo, icon('file'), h('span', { class: 'grow truncate' }, selected.name), h('span', { class: 'muted small' }, fmtBytes(selected.size)), remove);
  }

  const form = h('form', { class: 'stack' },
    h('details', { class: 'help' },
      h('summary', {}, 'Quais planilhas são aceitas?'),
      h('ul', {},
        h('li', {}, h('strong', {}, 'Matriz do curso'), ' – ex.: ', h('code', {}, '1502_ENGCOMP_PADRAO.xlsx'), ', com as colunas Cod_Pessoa, ANO, SEMESTRE e uma coluna por disciplina. O código e o nome do curso vêm do nome do arquivo.'),
        h('li', {}, h('strong', {}, 'Notas brutas do sistema acadêmico'), ' – o curso é identificado pela coluna Cod_Curso.'),
      ),
      h('p', { class: 'muted small' }, 'Se o curso já existir, as notas são atualizadas e os novos alunos são adicionados.')),
    zone, fileInfo,
    h('div', { class: 'form-actions' }, submit),
    result,
  );

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selected) return;
    submit.disabled = true;
    try {
      const data = await runLongTask(result, { label: `Importando ${selected.name}…` }, (signal) => api.uploadHistory(selected, signal));
      if (!data) return;
      const grades = data.courses.reduce((s, c) => s + (c.grades_inserted || 0) + (c.grades_updated || 0), 0);
      const newStudents = data.courses.reduce((s, c) => s + (c.new_students || 0), 0);
      setChildren(result, 
        alert('success', `Importação concluída: ${data.course_name}`, h('ul', {},
          h('li', {}, `${fmtInt(data.records)} registros de aluno/semestre`),
          h('li', {}, `${fmtInt(grades)} notas gravadas`),
          h('li', {}, `${fmtInt(newStudents)} alunos novos`))),
        data.warnings?.length ? alert('warning', `${data.warnings.length} aviso(s) durante a leitura`, h('ul', {}, data.warnings.map((w) => h('li', {}, w)))) : null,
        h('p', {}, h('a', { href: '#/', class: 'btn btn-secondary btn-sm' }, 'Abrir a visão do curso', icon('arrowR'))),
      );
      toast('Histórico importado.');
      selected = null; showFile();
      invalidateCourses();
      invalidateCourseData();
      loadImports();
    } catch (err) {
      setChildren(result, alert('error', 'A importação falhou', err.message));
      submit.disabled = false;
    }
  });

  // ---------------- Histórico de importações
  const importsBody = h('div', {}, skeletonRows(3));
  async function loadImports() {
    try {
      const [imports, courses] = await Promise.all([api.imports(), loadCourses(api.courses)]);
      if (!imports.length) {
        setChildren(importsBody, emptyState('Nenhuma importação realizada', 'Os arquivos importados aparecerão aqui.'));
        return;
      }
      const courseOf = (id) => courses.find((c) => c.id === id);
      setChildren(importsBody, h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('caption', { class: 'sr-only' }, 'Importações realizadas, da mais recente para a mais antiga'),
        h('thead', {}, h('tr', {},
          h('th', { scope: 'col' }, 'Data'), h('th', { scope: 'col' }, 'Arquivo'), h('th', { scope: 'col' }, 'Curso'),
          h('th', { scope: 'col', class: 'actions' }, h('span', { class: 'sr-only' }, 'Ações')))),
        h('tbody', {}, imports.map((imp) => {
          const c = courseOf(imp.course_id);
          const cName = c ? courseLabel(c) : `Curso #${imp.course_id}`;
          const del = h('button', { type: 'button', class: 'btn btn-ghost-danger btn-sm', 'aria-label': `Excluir os dados do curso ${cName}` }, icon('trash'), h('span', {}, 'Excluir'));
          del.addEventListener('click', async () => {
            const ok = await confirmDialog({
              title: 'Excluir os dados deste curso?',
              message: [
                h('p', {}, 'Excluir esta importação remove ', h('strong', {}, 'todo o curso ', cName),
                  ': alunos, disciplinas, notas e as demais importações desse curso.'),
                h('p', {}, 'Esta ação não pode ser desfeita.'),
              ],
              confirmLabel: 'Excluir curso e dados',
              danger: true,
              requireText: c ? c.code : String(imp.course_id),
            });
            if (!ok) return;
            del.disabled = true;
            try {
              await api.deleteImport(imp.id);
              toast(`Dados do curso ${cName} removidos.`);
              invalidateCourses();
              invalidateCourseData();
              loadImports();
            } catch (err) {
              toast(err.message, 'error');
              del.disabled = false;
            }
          });
          return h('tr', {},
            h('td', { class: 'nowrap' }, h('time', { datetime: imp.imported_at }, fmtDate(imp.imported_at))),
            h('td', { class: 'break' }, imp.filename),
            h('td', {}, cName),
            h('td', { class: 'actions' }, del));
        })))));
    } catch (err) {
      setChildren(importsBody, alert('error', 'Não foi possível listar as importações', err.message));
    }
  }
  loadImports();

  return h('div', { class: 'page' },
    pageHeader('Importar histórico', 'Envie a planilha de notas de um curso para alimentar o histórico e o modelo de previsão.'),
    card('Nova importação', form, { id: 'upload' }),
    card('Importações realizadas', importsBody, { id: 'imports', description: 'Excluir uma importação apaga todos os dados do curso correspondente.' }),
  );
}
