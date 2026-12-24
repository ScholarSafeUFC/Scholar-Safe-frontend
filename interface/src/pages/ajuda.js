// Ajuda e glossário: o roteiro de uso para a coordenação, as definições que as telas usam
// (as mesmas de analytics.js) e uma seção para quem mantém o sistema.
import { APPROVAL, ALERT_SHARE, PATTERNS, STAGES } from '../analytics.js';
import { h, icon, pageHeader, card, fmtPct } from '../ui.js';

const STEPS = [
  ['dashboard', 'Veja o semestre', '#/', 'Visão do curso',
    'Comece pelo resumo: quantos alunos cursaram, quantos estão na faixa de risco alto e em que turmas eles se concentram. Troque o curso e o semestre no cabeçalho.'],
  ['contact', 'Decida quem contatar', '#/lista', 'Lista de contato',
    'Informe quantos alunos a coordenação consegue contatar (capacidade). A lista mostra primeiro os de maior risco, com o motivo de cada alerta.'],
  ['check', 'Registre os contatos', '#/lista', 'Lista de contato',
    'Use "marcar contato" em cada aluno atendido. A marcação fica salva neste navegador e a barra de progresso mostra quanto falta.'],
  ['rewind', 'Confira se a lista acerta', '#/retrospectiva', 'Retrospectiva',
    'Nos semestres já fechados, veja quantos dos alunos que não voltaram estavam na lista. É a medida de confiança do alerta.'],
];

export function render() {
  const header = pageHeader('Ajuda e glossário',
    'Como usar o ScholarSafe no acompanhamento de um curso e o que significa cada termo das telas.');

  const steps = card('Como usar, em quatro passos', h('ol', { class: 'help-steps' }, STEPS.map(([ic, title, href, page, text], i) =>
    h('li', {},
      h('span', { class: 'help-step-n', 'aria-hidden': 'true' }, String(i + 1)),
      h('div', {},
        h('h3', {}, icon(ic), title),
        h('p', {}, text),
        h('a', { href, class: 'link' }, `Abrir ${page}`))))), { id: 'help-steps' });

  const term = (t, ...d) => [h('dt', {}, t), h('dd', {}, d)];
  const glossary = card('Glossário', h('dl', { class: 'glossary' },
    term('Não voltar ao curso', 'O aluno cursou o semestre e não tem nenhuma nota no semestre seguinte do calendário. Não é o mesmo que abandonar os estudos: transferência de curso também conta.'),
    term('Escore de risco', 'Taxa de alunos que, nos semestres anteriores deste curso, estavam na mesma situação e não voltaram. A situação combina a aprovação no semestre, a etapa no curso e o padrão de trajetória. Só entram semestres cujo desfecho já era conhecido, então o escore não usa o futuro.'),
    term('Faixa de risco', `Posição do aluno entre os que cursaram o semestre, do maior escore para o menor: muito alto (os 10% primeiros), alto (até ${fmtPct(ALERT_SHARE, 0)}), moderado (até 50%) e baixo (os demais). Compare faixas só dentro do mesmo curso e semestre.`),
    term('Alerta', `Aluno na faixa muito alta ou alta (os ${fmtPct(ALERT_SHARE, 0)} de maior escore). O alerta diz que o aluno está numa situação de risco neste semestre; não diz que ele vai sair, nem por quê.`),
    term('Capacidade', 'Quantos alunos a coordenação consegue contatar no semestre. Define o tamanho da seção "Contatar neste semestre" da lista; os demais alertados ficam em "Acompanhar".'),
    term('Aprovou', `Nota final maior ou igual a ${APPROVAL}.`),
    term('Etapa no curso', STAGES.map((s) => s.label).join(' · '), '. Conta os semestres do calendário desde o primeiro semestre com notas no curso, incluindo os de interrupção.'),
    term('Padrão de trajetória', h('ul', {}, PATTERNS.map((p) => h('li', {}, h('strong', {}, p.label), `: ${p.hint}.`)))),
    term('Interrupção', 'O aluno ficou ao menos um semestre sem notas e voltou depois. Só dá para saber em semestres já fechados.'),
    term('Provável conclusão', 'O aluno saiu depois de aprovar quase todas as disciplinas que os alunos do curso costumam aprovar. Não conta como saída.'),
    term('CMF', 'Modelo que prevê as notas de cada aluno nas disciplinas que ele ainda não cursou, a partir das notas da turma e dos dados de ingresso (ENEM, cota). É usado na tela Previsão de notas e, se escolhido no cabeçalho, no escore "Histórico + CMF".'),
    term('Escore "Histórico + CMF"', 'O escore histórico com mais uma informação: a média que o CMF prevê para o aluno. "Só CMF" ordena só pela média prevista e serve de comparação na Retrospectiva.'),
  ), { id: 'help-glossary' });

  const keys = card('Atalhos de teclado', h('dl', { class: 'glossary keys' },
    term(h('kbd', {}, '?'), 'Abre esta ajuda.'),
    term(h('kbd', {}, '/'), 'Vai para a busca de aluno da tela (Lista de contato, Histórico de notas).'),
    term(h('kbd', {}, 'Esc'), 'Fecha o menu lateral e as caixas de confirmação.'),
    term([h('kbd', {}, 'Tab'), ' / ', h('kbd', {}, 'Shift'), ' + ', h('kbd', {}, 'Tab')], 'Percorre os controles. O primeiro Tab da página oferece "Ir para o conteúdo".'),
  ), { id: 'help-keys' });

  const dev = card('Para a equipe técnica', h('div', { class: 'stack' },
    h('ul', { class: 'help-list' },
      h('li', {}, 'Documentação da API do backend: ', h('a', { href: '/docs', target: '_blank', rel: 'noopener' }, '/docs (abre em nova aba)'), '.'),
      h('li', {}, 'Links diretos: ', h('code', {}, '#/lista?aluno=COD'), ', ', h('code', {}, '#/historico?aluno=COD'), ', ',
        h('code', {}, '#/validacao?aluno=COD&sem=2025.1'), ', ', h('code', {}, '#/cmf?aluno=COD'), ' e ', h('code', {}, '#/lista?turma=2024.1'), '.'),
      h('li', {}, 'Os indicadores de permanência são calculados no navegador (src/analytics.js) a partir de GET /api/courses/{id}/trajectories; o CMF roda no backend.'),
      h('li', {}, 'Ficam no localStorage deste navegador: tema (ss-theme), escore escolhido (ss-score), modelo e cenário do CMF (ss-cmf) e as marcações de contato (ss-contacts:curso:semestre).'))),
  { id: 'help-dev', eyebrow: 'Desenvolvedores' });

  return h('div', { class: 'page' }, header, steps, glossary, keys, dev);
}
