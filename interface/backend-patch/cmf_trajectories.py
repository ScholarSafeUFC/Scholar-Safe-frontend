"""
Previsões do CMF por semestre, para o escore das abas de acompanhamento.

Para cada semestre S do curso, treina o CMF (SVT + fit_dna_academico, os mesmos passos
de /api/predict/compare) só com as notas lançadas até S e, para cada aluno que cursou S,
guarda a média que o modelo prevê nas disciplinas que ele ainda não aprovou. O frontend
usa esse número como mais uma variável do escore e compara na Retrospectiva.

Diferenças em relação às rotas de predição do backend:
- corte temporal: o modelo de S nunca vê notas de semestres posteriores, para que a
  Retrospectiva mostre o que a lista teria visto na época;
- valores iniciais com semente fixa (np.random.default_rng), então o resultado é
  reproduzível; cada semestre parte dos fatores do semestre anterior (warm start), o que
  só usa informação ainda mais antiga e reduz as iterações;
- treina uma vez por versão dos dados e guarda o resultado em disco (CMF_CACHE_DIR).
  O cálculo de um curso leva minutos, então roda numa thread e a rota informa o progresso.

Rota: GET /api/courses/{course_id}/cmf-scores
  {"status": "running", "done": 3, "total": 19, "elapsed": 41.2}
  {"status": "ready", "course_id": 1, "semesters": {"2021.1": {"<cod>": 6.42, ...}}, "meta": {...}}
  {"status": "error", "detail": "..."}
"""
import json
import os
import re
import threading
import time
from pathlib import Path

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

import auth
import cmf_model
import models
from database import SessionLocal, get_db

# Sem prefixo: frontend_api.py inclui este router no dele, que já tem o prefixo /api.
router = APIRouter()

VERSION = "cmf-acomp-1"
APPROVAL = 5.0        # mesmo corte de aprovação das abas de acompanhamento
MIN_COL_OBS = 10      # disciplina entra na matriz de S com ao menos 10 alunos com nota
SEED = 0
SEM_RE = re.compile(r"^\d{4}\.[12]$")
CACHE_DIR = Path(os.getenv("CMF_CACHE_DIR", Path(__file__).resolve().parent / "data" / "cmf_cache"))

_jobs = {}                       # course_id -> estado do cálculo
_jobs_lock = threading.Lock()
_run_lock = threading.Lock()     # um curso por vez: o treino ocupa a CPU


def _sem_idx(s: str) -> int:
    y, h = s.split(".")
    return int(y) * 2 + int(h) - 1


def _fingerprint(db: Session, course_id: int) -> str:
    n, max_id, total = (
        db.query(func.count(models.Grade.id), func.max(models.Grade.id), func.sum(models.Grade.grade))
        .join(models.Student, models.Grade.student_id == models.Student.id)
        .filter(models.Student.course_id == course_id)
        .one()
    )
    return f"{VERSION}|{n}|{max_id}|{round(float(total or 0), 2)}"


def _cache_path(course_id: int) -> Path:
    return CACHE_DIR / f"course_{course_id}.json"


def _read_cache(course_id: int, fp: str):
    p = _cache_path(course_id)
    if not p.exists():
        return None
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if data.get("fingerprint") == fp else None


def _load_grades(db: Session, course_id: int) -> pd.DataFrame:
    rows = (
        db.query(models.Grade.id, models.Grade.student_id, models.Student.cod_pessoa,
                 models.Grade.discipline_id, models.Grade.semester, models.Grade.grade)
        .join(models.Student, models.Grade.student_id == models.Student.id)
        .filter(models.Student.course_id == course_id, models.Grade.grade.isnot(None))
        .all()
    )
    df = pd.DataFrame(rows, columns=["id", "student_id", "cod", "discipline_id", "semester", "grade"])
    df = df[df.semester.astype(str).str.match(SEM_RE)].copy()
    df["idx"] = df.semester.map(_sem_idx)
    return df.sort_values(["idx", "id"])


def _semesters(df: pd.DataFrame):
    """Mesmo critério do frontend: semestres com ao menos max(10, 10% do pico) alunos."""
    active = df.groupby("idx").student_id.nunique()
    if active.empty:
        return []
    keep = active[active >= max(10, active.max() * 0.1)].index
    return sorted(int(i) for i in keep)


def _compute(course_id: int, fp: str):
    t0 = time.time()
    db = SessionLocal()
    try:
        df = _load_grades(db, course_id)
    finally:
        db.close()
    sems = _semesters(df)
    with _jobs_lock:
        _jobs[course_id].update(total=len(sems))

    rng = np.random.default_rng(SEED)
    prev_X, prev_H = {}, {}          # fatores do semestre anterior (warm start)
    out = {}
    for k, s_idx in enumerate(sems):
        upto = df[df.idx <= s_idx]
        # Última tentativa até S em cada disciplina (mesma regra de get_course_matrices).
        last = upto.groupby(["student_id", "discipline_id"]).grade.last().unstack()
        cols = last.columns[last.notna().sum() >= MIN_COL_OBS]
        last = last[cols]
        last = last[last.notna().any(axis=1)]
        Y = last.to_numpy(dtype=float, copy=True)
        sids, dids = list(last.index), list(last.columns)

        Y_full = np.round(cmf_model.svt_complete(Y, rank=20, tol=1e-5, max_iters=2000), 1)
        L = 4
        X0 = np.vstack([prev_X.get(s, np.abs(rng.standard_normal(L)) * 0.1 + 0.5) for s in sids])
        H0 = np.vstack([prev_H.get(d, np.abs(rng.standard_normal(L)) * 0.1 + 0.5) for d in dids])
        X, H, _ = cmf_model.fit_dna_academico(Y_full, ~np.isnan(Y_full), L=L, X0=X0, H0=H0)
        prev_X = dict(zip(sids, X))
        prev_H = dict(zip(dids, H))

        pred = np.clip(X @ H.T, 0.0, 10.0)
        approved = np.nan_to_num(Y, nan=-1.0) >= APPROVAL
        row_of = {sid: i for i, sid in enumerate(sids)}
        cur = df[df.idx == s_idx][["student_id", "cod"]].drop_duplicates("student_id")
        values = {}
        for sid, cod in cur.itertuples(index=False):
            i = row_of.get(sid)
            if i is None:
                continue
            pending = ~approved[i]
            v = pred[i, pending].mean() if pending.any() else pred[i].mean()
            values[str(cod)] = round(float(v), 2)
        out[f"{s_idx // 2}.{s_idx % 2 + 1}"] = values
        with _jobs_lock:
            _jobs[course_id].update(done=k + 1)

    result = {
        "status": "ready",
        "course_id": course_id,
        "fingerprint": fp,
        "semesters": out,
        "meta": {
            "version": VERSION,
            "seconds": round(time.time() - t0, 1),
            "trained_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
            "approval": APPROVAL,
            "min_col_obs": MIN_COL_OBS,
            "value": "média prevista pelo CMF nas disciplinas ainda não aprovadas até o semestre",
        },
    }
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = _cache_path(course_id).with_suffix(".tmp")
    tmp.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, _cache_path(course_id))
    return result


def _worker(course_id: int, fp: str):
    with _run_lock:
        try:
            _compute(course_id, fp)
            with _jobs_lock:
                _jobs.pop(course_id, None)
        except Exception as exc:  # o erro aparece para o frontend na próxima consulta
            with _jobs_lock:
                _jobs[course_id] = {"status": "error", "detail": f"{type(exc).__name__}: {exc}", "fp": fp}


@router.get("/courses/{course_id}/cmf-scores")
def cmf_scores(
    course_id: int,
    retry: bool = False,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user_api),
):
    if not db.query(models.Course.id).filter(models.Course.id == course_id).first():
        raise HTTPException(status_code=404, detail="Curso não encontrado")
    fp = _fingerprint(db, course_id)
    cached = _read_cache(course_id, fp)
    if cached:
        return cached

    with _jobs_lock:
        job = _jobs.get(course_id)
        if job and job.get("fp") == fp and job["status"] == "running":
            return {"status": "running", "done": job["done"], "total": job["total"],
                    "elapsed": round(time.time() - job["started"], 1)}
        if job and job.get("fp") == fp and job["status"] == "error" and not retry:
            return {"status": "error", "detail": job["detail"]}
        _jobs[course_id] = {"status": "running", "done": 0, "total": 0, "started": time.time(), "fp": fp}
    threading.Thread(target=_worker, args=(course_id, fp), daemon=True).start()
    return {"status": "running", "done": 0, "total": 0, "elapsed": 0}
