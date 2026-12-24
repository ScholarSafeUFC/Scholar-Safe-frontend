// Dados de acompanhamento do curso selecionado: busca as trajetórias uma vez por
// curso, prepara o modelo de indicadores e memoriza as análises por semestre.
// As previsões do CMF chegam depois (o backend treina um modelo por semestre, em segundo
// plano): cmfEvents avisa cada mudança de estado. O modelo (hiperparâmetros) e o cenário de
// contexto do CMF vêm de cmfConfig, escolhidos na tela CMF.
import { api } from './api.js';
import { prepare, analyze, retrospective, attachCmf } from './analytics.js';

const cache = new Map(); // courseId -> Promise<entry>
const POLL_MS = 5000;

/** Dispara 'change' (detail: { courseId, cmf }) quando o estado do CMF de um curso muda. */
export const cmfEvents = new EventTarget();

export function loadCourseData(courseId, force = false) {
  const cfg = cmfConfig.get();
  const key = `${courseId}|${cfg.modelId}|${cfg.scenario}`;
  if (force) dispose(key);
  if (!cache.has(key)) {
    const p = api.trajectories(courseId).then((data) => {
      const model = prepare(data);
      const analyses = new Map();
      const retros = new Map();
      // Sem previsões do CMF, os métodos que dependem dele caem no escore histórico.
      const eff = (method) => (model.hasCmf ? method : 'base');
      const entry = {
        courseId: String(courseId),
        cmfConfig: cfg,
        model,
        cmf: { status: 'idle', done: 0, total: 0, detail: '' },
        analysis: (sem, method = 'base') => {
          const k = `${eff(method)}|${sem}`;
          if (!analyses.has(k)) analyses.set(k, analyze(model, sem, eff(method)));
          return analyses.get(k);
        },
        retro: (method = 'base') => {
          const m = eff(method);
          if (!retros.has(m)) retros.set(m, retrospective(model, m));
          return retros.get(m);
        },
        retryCmf: () => pollCmf(entry, true),
        clearAnalyses: () => { analyses.clear(); retros.clear(); },
        disposed: false,
      };
      pollCmf(entry);
      return entry;
    });
    p.catch(() => cache.delete(key)); // não guarda falhas
    cache.set(key, p);
  }
  return cache.get(key);
}

function setCmf(entry, patch) {
  Object.assign(entry.cmf, patch);
  cmfEvents.dispatchEvent(new CustomEvent('change', { detail: { courseId: entry.courseId, cmf: entry.cmf } }));
}

async function pollCmf(entry, retry = false) {
  if (entry.disposed || entry.model.hasCmf || entry.inflight) return;
  clearTimeout(entry.timer);
  entry.inflight = true;
  let res;
  try {
    res = await api.cmfScores(entry.courseId, { ...entry.cmfConfig, retry });
  } catch (err) {
    if (!entry.disposed) {
      const missing = err.status === 404 || err.status === 405;
      setCmf(entry, { status: missing ? 'missing' : 'error', detail: err.message });
    }
    return;
  } finally {
    entry.inflight = false;
  }
  if (entry.disposed) return;
  if (res.status === 'ready') {
    attachCmf(entry.model, res);
    entry.clearAnalyses(); // as linhas passam a trazer a média prevista
    setCmf(entry, { status: 'ready', detail: '' });
  } else if (res.status === 'running') {
    setCmf(entry, { status: 'running', done: res.done, total: res.total, elapsed: res.elapsed });
    entry.timer = setTimeout(() => pollCmf(entry), POLL_MS);
  } else {
    setCmf(entry, { status: 'error', detail: res.detail || 'erro desconhecido' });
  }
}

function dispose(key) {
  const p = cache.get(key);
  cache.delete(key);
  p?.then((e) => { e.disposed = true; clearTimeout(e.timer); }, () => {});
}

export const invalidateCourseData = () => { [...cache.keys()].forEach(dispose); };

/** Semestre escolhido no cabeçalho (vale para todas as abas de acompanhamento). */
export const semesterMemory = {
  get: () => { try { return sessionStorage.getItem('ss-sem') || ''; } catch { return ''; } },
  set: (s) => { try { sessionStorage.setItem('ss-sem', s); } catch { /* sem storage */ } },
};

/**
 * Modelo e cenário de contexto do escore CMF. O modelo é um dos cadastrados em Modelos: os
 * hiperparâmetros dele (F, lambd, lr, max_iter, seed...) são os que o backend usa no treino.
 * Trocar a configuração recarrega os dados de acompanhamento.
 */
export const CMF_DEFAULT = { modelId: '1', scenario: 'ENEM_cota' };
export const cmfConfig = {
  get() {
    try {
      const v = JSON.parse(localStorage.getItem('ss-cmf') || '{}');
      return {
        modelId: /^\d+$/.test(String(v.modelId)) ? String(v.modelId) : CMF_DEFAULT.modelId,
        scenario: typeof v.scenario === 'string' && v.scenario ? v.scenario : CMF_DEFAULT.scenario,
      };
    } catch { return { ...CMF_DEFAULT }; }
  },
  set(cfg) {
    try { localStorage.setItem('ss-cmf', JSON.stringify({ modelId: String(cfg.modelId), scenario: cfg.scenario })); } catch { /* sem storage */ }
    invalidateCourseData();
  },
};

/** Escore escolhido no cabeçalho: 'base' (histórico) ou 'cmf' (histórico + CMF). */
export const scoreMemory = {
  get: () => { try { return localStorage.getItem('ss-score') === 'cmf' ? 'cmf' : 'base'; } catch { return 'base'; } },
  set: (m) => { try { localStorage.setItem('ss-score', m); } catch { /* sem storage */ } },
};

/**
 * Contatos marcados na lista. Ficam neste navegador (localStorage), por curso e semestre:
 * o backend ainda não tem onde registrá-los.
 */
export const contacts = {
  key: (courseId, sem) => `ss-contacts:${courseId}:${sem}`,
  all(courseId, sem) {
    try { return JSON.parse(localStorage.getItem(this.key(courseId, sem)) || '{}'); } catch { return {}; }
  },
  toggle(courseId, sem, cod) {
    const all = this.all(courseId, sem);
    if (all[cod]) delete all[cod]; else all[cod] = new Date().toISOString();
    try { localStorage.setItem(this.key(courseId, sem), JSON.stringify(all)); } catch { /* sem storage */ }
    return Boolean(all[cod]);
  },
};
