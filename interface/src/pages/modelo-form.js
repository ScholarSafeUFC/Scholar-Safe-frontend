import { api } from '../api.js';
import { h, icon, pageHeader, card, field, select, button, alert, toast, techDetails, setChildren } from '../ui.js';

const LANGUAGES = ['Python', 'Julia', 'C', 'R', 'Octave', 'MATLAB', 'Outro'];
const TYPES = ['float', 'int', 'str', 'bool', 'list', 'dict'];

export async function render({ params, navigate, onCleanup }) {
  const editing = Boolean(params.id);
  let model = { name: '', description: '', language: 'Python', parameters: [], hyperparameters: [] };

  if (editing) {
    try {
      model = await api.getModel(params.id);
    } catch (err) {
      if (err.status === 404 || err.status === 405) {
        return h('div', { class: 'page' }, pageHeader('Editar modelo'),
          alert('warning', 'A edição de modelos ainda não está disponível neste servidor', [
            h('p', {}, 'O servidor precisa ser atualizado pela equipe técnica.'),
            techDetails(h('p', {}, 'Falta a rota GET /api/models/{id}. Atualize o ScholarSafe-Backend para a versão com frontend_api.py (veja o README).'))]),
          h('p', {}, h('a', { href: '#/modelos', class: 'link' }, '← Voltar para modelos')));
      }
      throw err;
    }
  }

  let dirty = false;
  const markDirty = () => { dirty = true; };
  const beforeUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);
  onCleanup(() => window.removeEventListener('beforeunload', beforeUnload));

  const name = h('input', { type: 'text', maxlength: '120', value: model.name, placeholder: 'Ex.: CMF – Evasão Engenharia 2026' });
  const lang = select(LANGUAGES.map((l) => ({ value: l, label: l })), { value: LANGUAGES.includes(model.language) ? model.language : 'Outro' });
  const desc = h('textarea', { rows: '3', placeholder: 'Para que serve o modelo e como ele funciona.' }, model.description);
  const fName = field({ label: 'Nome do modelo', id: 'm-name', input: name, required: true });
  const fLang = field({ label: 'Linguagem', id: 'm-lang', input: lang, required: true });
  const fDesc = field({ label: 'Descrição', id: 'm-desc', input: desc, required: true });

  // Tabela editável de linhas (atributos / hiperparâmetros).
  const typesList = h('datalist', { id: 'types-list' }, TYPES.map((t) => h('option', { value: t })));

  function rowsEditor({ key, columns, items, addLabel, emptyText }) {
    const body = h('div', { class: 'rows' });
    const empty = h('p', { class: 'muted small rows-empty' }, emptyText);
    const refresh = () => { empty.hidden = body.children.length > 0; };

    const addRow = (values = {}, focus = false) => {
      const idx = body.children.length + 1;
      const inputs = columns.map((c) => {
        const input = h('input', {
          type: 'text', name: c.key, value: values[c.key] ?? '', placeholder: c.placeholder,
          list: c.key === 'data_type' ? 'types-list' : null,
          'aria-label': `${c.label} (linha ${idx})`, required: true,
        });
        return h('div', { class: 'row-cell' }, input);
      });
      const remove = h('button', { type: 'button', class: 'icon-btn danger', 'aria-label': `Remover linha ${idx}`, title: 'Remover linha' }, icon('trash'));
      const row = h('div', { class: 'row-line' }, inputs, remove);
      remove.addEventListener('click', () => {
        const next = row.nextElementSibling || row.previousElementSibling;
        row.remove(); refresh(); markDirty();
        (next?.querySelector('input') || addBtn).focus();
      });
      body.append(row);
      refresh();
      if (focus) inputs[0].querySelector('input').focus();
    };

    const addBtn = button(addLabel, { variant: 'secondary', size: 'sm', iconName: 'plus', onClick: () => { addRow({}, true); markDirty(); } });
    items.forEach((it) => addRow(it));
    refresh();

    const head = h('div', { class: 'row-line row-head', 'aria-hidden': 'true' }, columns.map((c) => h('span', {}, c.label)), h('span', {}));
    const el = h('div', { class: 'rows-editor', dataset: { key } }, head, body, empty, addBtn);
    el.values = () => [...body.children].map((row) => Object.fromEntries(
      [...row.querySelectorAll('input')].map((i) => [i.name, i.value.trim()])));
    el.validate = () => {
      let firstBad = null;
      body.querySelectorAll('input').forEach((i) => {
        const bad = !i.value.trim();
        i.setAttribute('aria-invalid', String(bad));
        if (bad && !firstBad) firstBad = i;
      });
      return firstBad;
    };
    return el;
  }

  const paramsEd = rowsEditor({
    key: 'parameters', items: model.parameters, addLabel: 'Adicionar atributo',
    emptyText: 'Nenhum atributo. Atributos são as entradas que o modelo espera (ex.: nota de Cálculo I).',
    columns: [
      { key: 'name', label: 'Nome', placeholder: 'ex.: nota_calculo_1' },
      { key: 'data_type', label: 'Tipo', placeholder: 'float' },
      { key: 'description', label: 'Descrição', placeholder: 'O que este atributo representa' },
    ],
  });
  const hyperEd = rowsEditor({
    key: 'hyperparameters', items: model.hyperparameters, addLabel: 'Adicionar hiperparâmetro',
    emptyText: 'Nenhum hiperparâmetro. Ex.: rank, tolerância, número de iterações.',
    columns: [
      { key: 'name', label: 'Nome', placeholder: 'ex.: rank' },
      { key: 'data_type', label: 'Tipo', placeholder: 'int' },
      { key: 'default_value', label: 'Valor padrão', placeholder: 'ex.: 20' },
    ],
  });

  const feedback = h('div', { 'aria-live': 'polite' });
  const save = button(editing ? 'Salvar alterações' : 'Cadastrar modelo', { type: 'submit', variant: 'primary' });
  const cancel = h('a', { href: '#/modelos', class: 'btn btn-secondary' }, 'Cancelar');

  const form = h('form', { class: 'page form-page', novalidate: true },
    pageHeader(editing ? `Editar modelo` : 'Novo modelo', editing ? model.name : 'Descreva o modelo e o que ele recebe como entrada.'),
    h('p', { class: 'muted small' }, 'Campos com * são obrigatórios.'),
    card('Informações básicas', h('div', { class: 'form-grid' }, h('div', { class: 'span-2' }, fName), fLang, h('div', { class: 'span-3' }, fDesc)), { id: 'basics' }),
    card('Atributos de entrada', paramsEd, { id: 'params', description: 'Variáveis que o modelo usa para prever (features).' }),
    card('Hiperparâmetros', hyperEd, { id: 'hypers', description: 'Configurações do treinamento e seus valores padrão.' }),
    typesList,
    feedback,
    h('div', { class: 'form-actions sticky-actions' }, cancel, save),
  );
  form.addEventListener('input', markDirty);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    feedback.replaceChildren();
    fName.setError(name.value.trim() ? '' : 'Informe o nome do modelo.');
    fDesc.setError(desc.value.trim() ? '' : 'Descreva brevemente o modelo.');
    const firstBad = (!name.value.trim() && name) || (!desc.value.trim() && desc) || paramsEd.validate() || hyperEd.validate();
    if (firstBad) {
      setChildren(feedback, alert('error', 'Revise os campos destacados', 'Preencha todos os campos obrigatórios, inclusive as linhas de atributos e hiperparâmetros (ou remova as linhas vazias).'));
      firstBad.focus();
      return;
    }

    const payload = {
      name: name.value.trim(),
      language: lang.value,
      description: desc.value.trim(),
      parameters: paramsEd.values(),
      hyperparameters: hyperEd.values(),
    };
    save.disabled = true;
    save.querySelector('.btn-label').textContent = 'Salvando…';
    try {
      if (editing) await api.updateModel(params.id, payload);
      else await api.createModel(payload);
      dirty = false;
      toast(editing ? 'Alterações salvas.' : `Modelo "${payload.name}" cadastrado.`);
      navigate('/modelos');
    } catch (err) {
      setChildren(feedback, alert('error', 'Não foi possível salvar', err.message));
      save.disabled = false;
      save.querySelector('.btn-label').textContent = editing ? 'Salvar alterações' : 'Cadastrar modelo';
    }
  });

  return form;
}
