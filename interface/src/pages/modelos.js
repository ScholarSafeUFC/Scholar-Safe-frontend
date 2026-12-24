import { api } from '../api.js';
import { h, icon, pageHeader, linkButton, alert, emptyState, confirmDialog, toast, button, setChildren } from '../ui.js';

export async function render() {
  const list = h('div', { class: 'models-grid' });
  const header = pageHeader('Modelos preditivos', 'Cadastre os modelos, seus atributos de entrada e hiperparâmetros.',
    [linkButton('Novo modelo', '#/modelos/novo', { variant: 'primary', iconName: 'plus' })]);

  let models;
  try {
    models = await api.listModels();
  } catch (err) {
    // GET /api/models ainda não existe no backend original (a lista era montada no template).
    if (err.status === 404 || err.status === 405) {
      return h('div', { class: 'page' }, header,
        alert('warning', 'A listagem de modelos depende de uma atualização do backend', [
          h('p', {}, 'O backend atual só exibe os modelos dentro do template HTML; não há a rota GET /api/models. ',
            'Atualize o ScholarSafe-Backend para a versão com frontend_api.py (veja o README) para listar e editar modelos aqui.'),
          h('p', {}, 'Enquanto isso, você já pode cadastrar novos modelos.'),
        ]));
    }
    throw err;
  }

  const renderList = () => {
    list.classList.toggle('models-grid', models.length > 0);
    if (!models.length) {
      setChildren(list, emptyState('Nenhum modelo cadastrado', 'Comece cadastrando o primeiro modelo preditivo.',
        linkButton('Cadastrar modelo', '#/modelos/novo', { variant: 'primary', iconName: 'plus' })));
      return;
    }
    setChildren(list, ...models.map(modelCard));
  };

  const modelCard = (m) => {
    const del = button('Excluir', { variant: 'ghost-danger', size: 'sm', iconName: 'trash', 'aria-label': `Excluir o modelo ${m.name}` });
    del.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Excluir modelo?',
        message: h('p', {}, 'O modelo ', h('strong', {}, m.name), ' e todos os seus atributos e hiperparâmetros serão removidos. Esta ação não pode ser desfeita.'),
        confirmLabel: 'Excluir modelo',
        danger: true,
      });
      if (!ok) return;
      del.disabled = true;
      try {
        await api.deleteModel(m.id);
        models = models.filter((x) => x.id !== m.id);
        toast(`Modelo "${m.name}" excluído.`);
        renderList();
      } catch (err) {
        toast(err.message, 'error');
        del.disabled = false;
      }
    });

    return h('article', { class: 'card model-card' },
      h('div', { class: 'model-head' },
        h('span', { class: 'stat-icon' }, icon('model')),
        h('div', { class: 'grow min-w-0' },
          h('h2', { class: 'h3 truncate', title: m.name }, m.name),
          h('span', { class: 'tag' }, m.language)),
      ),
      h('p', { class: 'muted clamp-3' }, m.description || 'Sem descrição.'),
      h('dl', { class: 'meta' },
        h('div', {}, h('dt', {}, 'Atributos'), h('dd', {}, String(m.parameters?.length ?? 0))),
        h('div', {}, h('dt', {}, 'Hiperparâmetros'), h('dd', {}, String(m.hyperparameters?.length ?? 0))),
      ),
      h('div', { class: 'card-foot' },
        h('a', { class: 'btn btn-secondary btn-sm', href: `#/modelos/${m.id}`, 'aria-label': `Editar o modelo ${m.name}` }, icon('edit'), h('span', {}, 'Editar')),
        del),
    );
  };

  renderList();
  return h('div', { class: 'page' }, header,
    alert('info', null, 'Hoje as predições usam sempre o modelo CMF (fatoração de matrizes) do backend; o cadastro registra os metadados dos modelos para integrações futuras.'),
    list);
}
