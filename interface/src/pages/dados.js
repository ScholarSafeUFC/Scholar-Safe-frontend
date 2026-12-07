import { api, ACCEPTED_EXTENSIONS } from '../api.js';
import {
  h, icon, pageHeader, card, button, alert, emptyState, dropzone, toast, runLongTask, confirmDialog,
  fmtBytes, fmtDate, fmtInt, skeletonRows, setChildren
} from '../ui.js';

const PAGE_SIZE = 100;

// Os CSVs gerados seguem o padrão <código>_<CURSO>_<tipo>.csv; os demais ficam em "Geral".
const groupOf = (name) => (name.match(/^(\d+_[A-Z0-9]+)_/) || [, 'Geral'])[1];
const shortName = (name) => name.replace(/^\d+_[A-Z0-9]+_/, '').replace(/\.csv$/i, '');

export async function render() {
  // ---------------- Envio de arquivos para o ETL
  let files = [];
  const fileList = h('ul', { class: 'file-list' });
  const submit = button('Processar arquivos', { type: 'submit', variant: 'primary', disabled: true });
  const result = h('div', { 'aria-live': 'polite' });

  function showFiles() {
    submit.disabled = !files.length;
    setChildren(fileList, ...files.map((f, i) => {
      const rm = h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remover ${f.name}` }, icon('close'));
      rm.addEventListener('click', () => { files.splice(i, 1); showFiles(); });
      return h('li', { class: 'file-chosen' }, icon('file'), h('span', { class: 'grow truncate' }, f.name), h('span', { class: 'muted small' }, fmtBytes(f.size)), rm);
    }));
  }

  const zone = dropzone({
    id: 'etl-files', accept: ACCEPTED_EXTENSIONS, multiple: true,
    title: 'Arraste as planilhas aqui ou clique para escolher',
    subtitle: 'Notas, alunos (Matrícula e Cod_Pessoa) e outras tabelas com matrícula, como o ENEM',
    onFiles: (list) => {
      const names = new Set(files.map((f) => f.name + f.size));
      files.push(...list.filter((f) => !names.has(f.name + f.size)));
      showFiles();
    },
  });

  const form = h('form', { class: 'stack' },
    alert('warning', null, 'Processar substitui todas as tabelas geradas anteriormente.'),
    zone, fileList, h('div', { class: 'form-actions' }, submit), result);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!files.length) return;
    const existing = listState.items.length;
    if (existing) {
      const ok = await confirmDialog({
        title: 'Substituir as tabelas atuais?',
        message: h('p', {}, `As ${existing} tabela(s) geradas anteriormente serão apagadas e substituídas pelo resultado deste processamento.`),
        confirmLabel: 'Processar e substituir',
      });
      if (!ok) return;
    }
    submit.disabled = true;
    try {
      const data = await runLongTask(result, { label: `Processando ${files.length} arquivo(s)…` }, (signal) => api.runEtl(files, signal));
      if (!data) return;
      setChildren(result, 
        alert('success', `${data.outputs.length} tabela(s) gerada(s)`, h('ul', {},
          data.outputs.map((o) => h('li', {}, `${o.file} – ${fmtInt(o.rows)} linhas, ${fmtInt(o.columns)} colunas`)))),
        data.warnings?.length ? alert('warning', `${data.warnings.length} aviso(s)`, h('ul', {}, data.warnings.map((w) => h('li', {}, w)))) : null,
      );
      toast('ETL concluído.');
      files = []; showFiles();
      const first = data.outputs.find((o) => o.kind === 'padrao') || data.outputs[0];
      await loadList(first?.file);
    } catch (err) {
      setChildren(result, alert('error', 'O processamento falhou', err.message));
      submit.disabled = false;
    }
  });

  // ---------------- Lista de tabelas e visualização
  const listState = { items: [] };
  const view = { name: null, offset: 0, total: 0 };
  const listEl = h('nav', { class: 'dataset-list', 'aria-label': 'Tabelas geradas' }, skeletonRows(4));

  const viewTitle = h('h2', { class: 'break', id: 'viewer-title' }, 'Selecione uma tabela');
  const viewInfo = h('span', { class: 'muted small', 'aria-live': 'polite' });
  const prev = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Página anterior' }, icon('chevronL'));
  const next = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Próxima página' }, icon('chevronR'));
  const download = h('a', { class: 'btn btn-secondary btn-sm', download: '' }, icon('download'), h('span', {}, 'Baixar CSV'));
  const toolbar = h('div', { class: 'viewer-toolbar', hidden: true }, viewInfo, h('div', { class: 'pager' }, prev, next), download);
  const tableHost = h('div', { class: 'table-wrap table-scroll', tabindex: '0', 'aria-labelledby': 'viewer-title' },
    emptyState('Nenhuma tabela aberta', 'Escolha uma tabela na lista ao lado.'));

  async function loadList(select) {
    try {
      listState.items = await api.datasets();
    } catch (err) {
      setChildren(listEl, alert('error', 'Erro ao listar as tabelas', err.message));
      return;
    }
    if (!listState.items.length) {
      setChildren(listEl, emptyState('Nenhuma tabela gerada', 'Envie planilhas acima para gerar as tabelas por curso.'));
      clearView();
      return;
    }
    const groups = new Map();
    listState.items.forEach((it) => {
      const g = groupOf(it.name);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(it);
    });
    const ordered = [...groups.keys()].sort((a, b) => (a === 'Geral') - (b === 'Geral') || a.localeCompare(b));
    setChildren(listEl, ...ordered.map((g) => h('div', { class: 'nav-group' },
      h('p', { class: 'nav-group-title' }, g.replace('_', ' · ')),
      h('ul', {}, groups.get(g).map((it) => h('li', {},
        h('button', {
          type: 'button', class: 'dataset-btn', dataset: { name: it.name }, title: it.name,
          onClick: () => openTable(it.name, 0),
        }, h('span', { class: 'truncate' }, shortName(it.name)),
        h('span', { class: 'muted small' }, `${fmtBytes(it.size_bytes)} · ${fmtDate(it.modified)}`))))))));

    const target = [select, view.name].find((n) => n && listState.items.some((i) => i.name === n));
    if (target) openTable(target, 0); else clearView();
  }

  function clearView() {
    view.name = null;
    viewTitle.textContent = 'Selecione uma tabela';
    toolbar.hidden = true;
    setChildren(tableHost, emptyState('Nenhuma tabela aberta', 'Escolha uma tabela na lista ao lado.'));
  }

  async function openTable(name, offset) {
    listEl.querySelectorAll('.dataset-btn').forEach((b) => {
      const on = b.dataset.name === name;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    tableHost.setAttribute('aria-busy', 'true');
    try {
      const data = await api.dataset(name, offset, PAGE_SIZE);
      Object.assign(view, { name, offset: data.offset, total: data.total_rows });
      viewTitle.textContent = name;
      toolbar.hidden = false;
      const end = Math.min(data.offset + data.rows.length, data.total_rows);
      viewInfo.textContent = data.total_rows
        ? `Linhas ${fmtInt(data.offset + 1)}–${fmtInt(end)} de ${fmtInt(data.total_rows)} · ${data.columns.length} colunas`
        : `0 linhas · ${data.columns.length} colunas`;
      prev.disabled = data.offset <= 0;
      next.disabled = end >= data.total_rows;
      download.href = api.datasetDownloadUrl(name);

      const thead = h('thead', {}, h('tr', {}, data.columns.map((c) => h('th', { scope: 'col' }, c))));
      const tbody = h('tbody');
      const frag = document.createDocumentFragment();
      data.rows.forEach((r) => frag.append(h('tr', {}, r.map((v) => h('td', {}, v)))));
      tbody.append(frag);
      setChildren(tableHost, h('table', { class: 'table table-dense' }, thead, tbody));
      tableHost.scrollTop = 0;
    } catch (err) {
      setChildren(tableHost, alert('error', `Não foi possível abrir ${name}`, err.message));
      toolbar.hidden = true;
    } finally {
      tableHost.removeAttribute('aria-busy');
    }
  }

  prev.addEventListener('click', () => view.name && openTable(view.name, Math.max(0, view.offset - PAGE_SIZE)));
  next.addEventListener('click', () => view.name && openTable(view.name, view.offset + PAGE_SIZE));
  loadList();

  return h('div', { class: 'page' },
    pageHeader('Tabelas (ETL)', 'Converta as planilhas acadêmicas em tabelas padronizadas por curso (anonimizadas) e consulte o resultado.'),
    card('Processar planilhas', form, { id: 'etl' }),
    h('div', { class: 'viewer' },
      card('Tabelas geradas', listEl, { id: 'ds-list', cls: 'viewer-list' }),
      h('section', { class: 'card viewer-main', 'aria-labelledby': 'viewer-title' },
        h('div', { class: 'card-head' }, viewTitle, toolbar), tableHost)),
  );
}
