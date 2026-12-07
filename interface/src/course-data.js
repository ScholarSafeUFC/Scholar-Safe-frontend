// Dados de acompanhamento do curso selecionado: busca as trajetórias uma vez por
// curso, prepara o modelo de indicadores e memoriza as análises por semestre.
// As previsões do CMF chegam depois (o backend leva minutos para treinar um modelo por
// semestre): cmfEvents avisa cada mudança de estado.
import { api } from './api.js';
import { prepare, analyze, retrospective, attachCmf } from './analytics.js';

const cache = new Map(); // courseId -> Promise<entry>
const POLL_MS = 5000;

/** Dispara 'change' (detail: { courseId, cmf }) quando o estado do CMF de um curso muda. */
export const cmfEvents = new EventTarget();

export function loadCourseData(courseId, force = false) {
  const key = String(courseId);
  if (force) dispose(key);
  if (!cache.has(key)) {
    const p = api.trajectories(courseId).then((data) => {
      const model = prepare(data);
      const analyses = new Map();
      const retros = new Map();
      // Sem previsões do CMF, os métodos que dependem dele caem no escore histórico.
      const eff = (method) => (model.hasCmf ? method : 'base');
      const entry = {
        courseId: key,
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
    res = await api.cmfScores(entry.courseId, retry);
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
