import { api, ACCEPTED_EXTENSIONS, CONTEXT_UPLOADS } from '../api.js';
import { invalidateCourseData } from '../course-data.js';
import {
  h, icon, pageHeader, card, button, alert, emptyState, dropzone, confirmDialog, toast, runLongTask,
  fmtDate, fmtInt, fmtBytes, invalidateCourses, loadCourses, courseLabel, skeletonRows, setChildren, techDetails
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
    pageHeader('Importar dados', 'Comece pelo histórico de notas de cada curso: ele alimenta o acompanhamento. Os dados de ingresso e a matriz curricular, mais abaixo, são usados só pela previsão de notas (CMF).'),
    card('Importar histórico de notas', form, { id: 'upload', eyebrow: 'Passo 1 · obrigatório' }),
    card('Históricos importados', importsBody, { id: 'imports', description: 'Excluir uma importação apaga todos os dados do curso correspondente.' }),
    contextCard(),
  );
}

// ---------------------------------------------------------------- Contexto do CMF

/**
 * Bases que o CMF do backend acopla às notas: censo de alunos (ALUNOS), enquete, ENEM e
 * a matriz curricular de cada curso (define as disciplinas e a ordem dos semestres).
 */
function contextCard() {
  const body = h('div', { class: 'stack' }, skeletonRows(4));
  const result = h('div', { 'aria-live': 'polite' });

  async function refresh() {
    let status; let courses = [];
    try {
      [status, courses] = await Promise.all([api.uploadsStatus(), loadCourses(api.courses)]);
    } catch (err) {
      setChildren(body, alert('error', 'Não foi possível ler os dados de ingresso', err.message));
      return;
    }
    const counts = { alunos: status.alunos_count, enquete: status.enquete_count, enem: status.enem_count };
    const rows = ['alunos', 'enquete', 'enem'].map((kind) => baseRow(kind, counts[kind] || 0));
    setChildren(body, h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('caption', { class: 'sr-only' }, 'Bases de dados de ingresso usadas pela previsão de notas'),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Base'), h('th', { scope: 'col', class: 'num' }, 'Registros'),
        h('th', { scope: 'col' }, 'Enviar arquivo'), h('th', { scope: 'col', class: 'actions' }, h('span', { class: 'sr-only' }, 'Ações')))),
      h('tbody', {}, rows))),
    curriculumBlock(status.curriculums || [], courses), result);
  }

  function upload(kind, file, opts, label) {
    return runLongTask(result, { label: `Importando ${file.name}…` }, (signal) => api.uploadContext(kind, file, opts, signal))
      .then((data) => {
        if (!data) return;
        setChildren(result, alert('success', `${label}: importação concluída`, data.message));
        toast(`${label} importado.`);
        invalidateCourseData(); // o escore CMF depende do contexto
        refresh();
      })
      .catch((err) => setChildren(result, alert('error', `${label}: a importação falhou`, err.message)));
  }

  function fileControls(kind, onSend, extra = []) {
    const spec = CONTEXT_UPLOADS[kind];
    const input = h('input', { type: 'file', accept: spec.accept.join(','), 'aria-label': `Arquivo: ${spec.label}` });
    const replace = h('input', { type: 'checkbox', checked: true });
    const send = button('Enviar', { variant: 'secondary', size: 'sm', iconName: 'upload', disabled: true });
    input.addEventListener('change', () => { send.disabled = !input.files.length; });
    send.addEventListener('click', async () => {
      const file = input.files[0];
      if (!file) return;
      if (!spec.accept.some((ext) => file.name.toLowerCase().endsWith(ext))) {
        toast(`Formato não aceito para ${spec.label}: use ${spec.accept.join(', ')}`, 'error');
        return;
      }
      send.disabled = true;
      if (await onSend(file, replace.checked) === false) { send.disabled = false; return; } // faltou um campo
      input.value = '';
    });
    return h('div', { class: 'stack', style: 'gap:6px' },
      h('div', { class: 'file-row' }, ...extra, input, send),
      h('label', { class: 'check', style: 'margin:0' }, replace, 'Substituir os registros atuais'),
      h('span', { class: 'muted small' }, `Formatos: ${spec.accept.join(', ')}`));
  }

  function baseRow(kind, count) {
    const spec = CONTEXT_UPLOADS[kind];
    const del = h('button', { type: 'button', class: 'btn btn-ghost-danger btn-sm', disabled: !count, 'aria-label': `Excluir a base ${spec.label}` },
      icon('trash'), h('span', {}, 'Excluir'));
    del.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: `Excluir a base ${spec.label}?`,
        message: [h('p', {}, `Todos os ${fmtInt(count)} registros serão removidos. A previsão de notas deixa de usar esses dados até uma nova importação.`),
          h('p', {}, 'Esta ação não pode ser desfeita.')],
        confirmLabel: 'Excluir base', danger: true, requireText: kind,
      });
      if (!ok) return;
      del.disabled = true;
      try {
        const res = await api.deleteContext(kind);
        toast(`${fmtInt(res.deleted)} registros removidos de ${spec.label}.`);
        invalidateCourseData();
        refresh();
      } catch (err) {
        toast(err.message, 'error');
        del.disabled = false;
      }
    });
    return h('tr', {},
      h('th', { scope: 'row' }, spec.label),
      h('td', { class: 'num' }, fmtInt(count)),
      h('td', {}, fileControls(kind, (file, replace) => upload(kind, file, { replace }, spec.label))),
      h('td', { class: 'actions' }, del));
  }

  function curriculumBlock(curriculums, courses) {
    const spec = CONTEXT_UPLOADS.curriculum;
    const courseSel = h('select', { 'aria-label': 'Curso da matriz curricular' },
      h('option', { value: '' }, 'Escolha o curso'),
      courses.map((c) => h('option', { value: c.id }, courseLabel(c))));
    const controls = fileControls('curriculum', (file, replace) => {
      if (!courseSel.value) { toast('Escolha o curso da matriz curricular.', 'error'); courseSel.focus(); return false; }
      return upload('curriculum', file, { replace, courseId: courseSel.value }, spec.label);
    }, [courseSel]);
    const list = curriculums.length
      ? h('ul', { class: 'stack', style: 'gap:6px;list-style:none;padding:0;margin:0' }, curriculums.map((c) => {
        const del = h('button', { type: 'button', class: 'btn btn-ghost-danger btn-sm', 'aria-label': `Excluir a matriz curricular de ${c.course_label}` },
          icon('trash'), h('span', {}, 'Excluir'));
        del.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: 'Excluir a matriz curricular?',
            message: h('p', {}, `As ${fmtInt(c.count)} disciplinas da matriz de ${c.course_label} serão removidas. O treino e a previsão de notas desse curso deixam de funcionar até uma nova importação.`),
            confirmLabel: 'Excluir matriz', danger: true,
          });
          if (!ok) return;
          del.disabled = true;
          try {
            await api.deleteCurriculum(c.course_id);
            toast('Matriz curricular removida.');
            invalidateCourseData();
            refresh();
          } catch (err) {
            toast(err.message, 'error');
            del.disabled = false;
          }
        });
        return h('li', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px' },
          h('span', {}, `${c.course_label}: `, h('strong', {}, fmtInt(c.count)), ' disciplinas'), del);
      }))
      : h('p', { class: 'muted small' }, 'Nenhuma matriz curricular importada.');
    return h('div', { class: 'stack' }, h('h3', {}, spec.label), list, controls);
  }

  refresh();
  return card('Dados para a previsão de notas', [body, techDetails(h('p', {},
    'O CMF acopla às notas o contexto do aluno (ALUNOS e ENEM; a enquete alimenta os atributos F_q1…F_q14) e usa a matriz curricular para escolher as disciplinas e ordenar os semestres.'))], {
    id: 'context', eyebrow: 'Passo 2 · opcional, para o CMF',
    description: 'Perfil de ingresso dos alunos (censo, ENEM, enquete) e a matriz curricular de cada curso. Depois de importar, treine o modelo de novo na tela Previsão de notas.',
  });
}
