// Cliente da API do ScholarSafe-Backend.
// A sessão é o cookie "access_token" (httponly) que o backend grava em POST /login;
// por isso todas as chamadas usam credentials: 'include' e a mesma origem (proxy).

const BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Disparado quando a sessão expira (401); o app volta para o login. */
export const onUnauthorized = new EventTarget();

function detailToText(detail, status) {
  if (!detail) return `Erro ${status}`;
  if (typeof detail === 'string') return detail;
  // Erros de validação do FastAPI: [{loc, msg, type}, ...]
  if (Array.isArray(detail)) {
    return detail.map((d) => `${(d.loc || []).slice(1).join('.') || 'campo'}: ${d.msg}`).join('; ');
  }
  return JSON.stringify(detail);
}

const FRIENDLY = {
  'Not authenticated': 'Sua sessão expirou. Entre novamente.',
  'Estudante não encontrado': 'Nenhum aluno com esse código foi encontrado nos dados importados.',
  'Username already registered': 'Esse nome de usuário já está em uso.',
};

export async function request(path, { method = 'GET', body, query, signal, raw = false } = {}) {
  let url = BASE + path;
  if (query) {
    const qs = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') qs.set(k, v);
    });
    const s = qs.toString();
    if (s) url += `?${s}`;
  }

  const init = { method, credentials: 'include', signal, headers: {} };
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, init);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError('Não foi possível conectar ao servidor. Verifique se o backend está em execução.', 0);
  }

  if (res.status === 401) {
    onUnauthorized.dispatchEvent(new Event('unauthorized'));
    throw new ApiError(FRIENDLY['Not authenticated'], 401);
  }
  if (!res.ok) {
    let detail;
    try { detail = (await res.json()).detail; } catch { /* resposta sem JSON */ }
    const text = detailToText(detail, res.status);
    throw new ApiError(FRIENDLY[text] || text, res.status);
  }
  if (raw) return res;
  if (res.status === 204) return null;
  const type = res.headers.get('content-type') || '';
  return type.includes('application/json') ? res.json() : res.text();
}

export const fileUrl = (path) => BASE + path;

// ---------------------------------------------------------------- Autenticação

/**
 * Usa o formulário de login do backend (POST /login, form-urlencoded).
 * Sucesso = redirecionamento 302 com Set-Cookie; falha = 400.
 */
export async function login(username, password) {
  const body = new URLSearchParams({ username, password });
  let res;
  try {
    res = await fetch(BASE + '/login', {
      method: 'POST',
      body,
      credentials: 'include',
      redirect: 'manual',
    });
  } catch {
    throw new ApiError('Não foi possível conectar ao servidor. Verifique se o backend está em execução.', 0);
  }
  if (res.type === 'opaqueredirect' || (res.status >= 200 && res.status < 400)) return true;
  if (res.status === 400) throw new ApiError('Usuário ou senha incorretos.', 400);
  throw new ApiError(`Falha no login (erro ${res.status}).`, res.status);
}

export async function logout() {
  try {
    await fetch(BASE + '/logout', { credentials: 'include', redirect: 'manual' });
  } catch { /* sai localmente mesmo sem resposta */ }
}

/**
 * Descobre o usuário logado. Usa GET /api/me (frontend_api.py do backend) e, se não existir,
 * testa uma rota protegida que já existe (GET /api/datasets).
 */
export async function currentUser() {
  const res = await fetch(BASE + '/api/me', { credentials: 'include' }).catch(() => null);
  if (!res) throw new ApiError('Não foi possível conectar ao servidor.', 0);
  if (res.ok) return res.json();
  if (res.status === 401) return null;
  const probe = await fetch(BASE + '/api/datasets', { credentials: 'include' }).catch(() => null);
  if (!probe) throw new ApiError('Não foi possível conectar ao servidor.', 0);
  if (probe.status === 401) return null;
  return { username: null };
}

// ---------------------------------------------------------------- Recursos

export const api = {
  // Modelos
  listModels: () => request('/api/models'),
  getModel: (id) => request(`/api/models/${id}`),
  createModel: (data) => request('/api/models', { method: 'POST', body: data }),
  updateModel: (id, data) => request(`/api/models/${id}`, { method: 'PUT', body: data }),
  deleteModel: (id) => request(`/api/models/${id}`, { method: 'DELETE' }),

  // Dados históricos
  courses: () => request('/api/courses'),
  disciplines: (courseId) => request('/api/disciplines', { query: { course_id: courseId } }),
  history: (filters) => request('/api/history', { query: filters }),
  avgBySemester: (filters) => request('/api/history/avg-by-semester', { query: filters }),
  // Notas do curso agrupadas por aluno e semestre (frontend_api.py do backend).
  trajectories: (courseId) => request(`/api/courses/${courseId}/trajectories`),
  // Escore CMF por semestre (cmf_trajectories.py): treina o CMF do backend
  // (coupled_matrix_completion_bcd3) com os hiperparâmetros do modelo e o cenário de contexto.
  cmfScores: (courseId, { modelId, scenario, retry = false } = {}) =>
    request(`/api/courses/${courseId}/cmf-scores`, {
      query: { model_id: modelId, scenario, retry: retry ? 'true' : undefined },
    }),
  imports: () => request('/api/imports'),
  deleteImport: (id) => request(`/api/imports/${id}`, { method: 'DELETE' }),
  uploadHistory: (file, signal) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('/api/upload_history', { method: 'POST', body: fd, signal });
  },

  // Predição (o backend treina o modelo a cada chamada: pode levar ~1 min)
  predictStudent: (courseId, knownGrades, signal) =>
    request('/api/predict/student', { method: 'POST', body: { course_id: courseId, known_grades: knownGrades }, signal }),
  predictCompare: (studentId, semester, signal, modelId = 1) =>
    request('/api/predict/compare', { method: 'POST', body: { model_id: modelId, student_id: studentId, semester }, signal }),

  // CMF (cmf_passo2.py): fatores gravados no banco, previsão por semestre e análise da turma
  cmfTrain: (courseId, { modelId, scenario }, signal) =>
    request(`/api/cmf/train_persist/${courseId}`, { method: 'POST', query: { model_id: modelId, scenario }, signal }),
  cmfPredictSemester: (courseId, codPessoa, semestreAlvo, incluirOptativas = false) =>
    request('/api/cmf/predict_semester', {
      query: { course_id: courseId, cod_pessoa: codPessoa, semestre_alvo: semestreAlvo, incluir_optativas: incluirOptativas ? 'true' : 'false' },
    }),
  cmfReportFilters: (courseId) => request(`/api/cmf/report_filters/${courseId}`),
  cmfReportAnalyze: (filters) => request('/api/cmf/report_analyze', { query: filters }),

  // Dados de contexto do CMF: censo de alunos, enquete, ENEM e matriz curricular
  uploadsStatus: () => request('/api/uploads/status'),
  uploadContext: (kind, file, { replace = true, courseId } = {}, signal) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('replace', replace ? 'true' : 'false');
    if (kind === 'curriculum') fd.append('course_id', String(courseId));
    return request(CONTEXT_UPLOADS[kind].path, { method: 'POST', body: fd, signal });
  },
  deleteContext: (kind) => request(`/api/uploads/${kind}`, { method: 'DELETE' }),
  deleteCurriculum: (courseId) => request(`/api/uploads/curriculum/${courseId}`, { method: 'DELETE' }),

  // ETL
  runEtl: (files, signal) => {
    const fd = new FormData();
    [...files].forEach((f) => fd.append('files', f));
    return request('/api/etl', { method: 'POST', body: fd, signal });
  },
  datasets: () => request('/api/datasets'),
  dataset: (name, offset, limit) =>
    request(`/api/datasets/${encodeURIComponent(name)}`, { query: { offset, limit } }),
  datasetDownloadUrl: (name) => fileUrl(`/api/datasets/${encodeURIComponent(name)}/download`),
};

/**
 * Bases de contexto do CMF e os formatos que cada leitor do backend aceita
 * (survey_import.read_tabular_file, enem_import.parse_enem_file, matrizcurricular_import).
 */
export const CONTEXT_UPLOADS = {
  alunos: { path: '/api/upload_alunos', label: 'Censo de alunos (ALUNOS)', accept: ['.csv', '.ods', '.tsv', '.txt', '.xls', '.xlsm', '.xlsx'] },
  enquete: { path: '/api/upload_enquete', label: 'Enquete', accept: ['.csv', '.ods', '.tsv', '.txt', '.xls', '.xlsm', '.xlsx'] },
  enem: { path: '/api/upload_enem', label: 'Notas do ENEM', accept: ['.csv', '.txt', '.xls', '.xlsx'] },
  curriculum: { path: '/api/upload_curriculum', label: 'Matriz curricular (PDF do IFCE)', accept: ['.pdf'] },
};

/** Cenários de contexto do CMF (enem_import.build_contexto_scenarios). */
export const CMF_SCENARIOS = [
  { value: 'ENEM_cota', label: 'ENEM + cota (padrão)' },
  { value: 'ENEM', label: 'ENEM' },
  { value: 'basico_cota', label: 'Básico + cota' },
  { value: 'basico', label: 'Básico' },
];
/** Nome legível do cenário (o código, como ENEM_cota, fica só nos detalhes técnicos). */
export const scenarioLabel = (v) => (CMF_SCENARIOS.find((s) => s.value === v)?.label || v || '').replace(/ \(padrão\)$/, '');

/** Extensões aceitas pelo ETL (extract_csv.SUPPORTED_EXTENSIONS no backend). */
export const ACCEPTED_EXTENSIONS = ['.csv', '.json', '.ods', '.parquet', '.pdf', '.tsv', '.txt', '.xls', '.xlsm', '.xlsx'];
