"""
Rotas JSON que o frontend separado (ScholarSafe-Frontend) precisa e que o backend
ainda não expõe: hoje a lista de modelos é montada só no template HTML, a tela
de edição chama um PUT /api/models/{id} que não existe e as abas de acompanhamento
precisam das notas do curso inteiro (GET /api/courses/{id}/trajectories).

Como aplicar (copie este arquivo para a raiz do ScholarSafe-Backend):

    # main.py, logo depois de `app = FastAPI(...)`
    from frontend_api import router as frontend_router, add_cors
    app.include_router(frontend_router)
    add_cors(app)   # só é necessário se o frontend rodar em outra origem, sem proxy

Nenhuma tabela nova é criada; só os modelos existentes em models.py são usados.
"""
import os
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

import auth
import models
import schemas
from database import get_db

router = APIRouter(prefix="/api", tags=["API - Frontend"])

# Previsões do CMF por semestre para o escore do acompanhamento (arquivo ao lado).
from cmf_trajectories import router as _cmf_router  # noqa: E402
router.include_router(_cmf_router)


@router.get("/me", response_model=schemas.UserResponse)
def read_me(current_user: models.User = Depends(auth.get_current_user_api)):
    """Usuário da sessão atual (cookie access_token ou header Bearer)."""
    return current_user


def _owned_model(db: Session, model_id: int, user: models.User) -> models.MLModel:
    model = (
        db.query(models.MLModel)
        .filter(models.MLModel.id == model_id, models.MLModel.owner_id == user.id)
        .first()
    )
    if not model:
        raise HTTPException(status_code=404, detail="Modelo não encontrado ou acesso negado")
    return model


@router.get("/models", response_model=List[schemas.MLModelResponse])
def list_models(db: Session = Depends(get_db), current_user: models.User = Depends(auth.get_current_user_api)):
    # Mesmo comportamento do dashboard original: lista todos os modelos cadastrados.
    return db.query(models.MLModel).order_by(models.MLModel.id).all()


@router.get("/models/{model_id}", response_model=schemas.MLModelResponse)
def get_model(model_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(auth.get_current_user_api)):
    return _owned_model(db, model_id, current_user)


@router.put("/models/{model_id}", response_model=schemas.MLModelResponse)
def update_model(
    model_id: int,
    payload: schemas.MLModelCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user_api),
):
    """Substitui nome, descrição, linguagem, atributos e hiperparâmetros do modelo."""
    model = _owned_model(db, model_id, current_user)
    model.name = payload.name
    model.description = payload.description
    model.language = payload.language
    # cascade="all, delete-orphan" em models.py remove as linhas antigas.
    model.parameters = [models.MLModelParam(**p.model_dump()) for p in payload.parameters]
    model.hyperparameters = [models.MLModelHyperparam(**p.model_dump()) for p in payload.hyperparameters]
    db.commit()
    db.refresh(model)
    return model


@router.get("/courses/{course_id}/trajectories")
def course_trajectories(
    course_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.get_current_user_api),
):
    """
    Todas as notas do curso agrupadas por aluno e semestre, em formato compacto.
    As telas de acompanhamento (visão do curso, lista de contato, retrospectiva)
    calculam aprovação, padrões de trajetória e saídas a partir daqui; /api/history
    não serve porque devolve no máximo 100 linhas.

    Resposta:
      {"course_id": 1,
       "disciplines": ["Cálculo I", ...],                 # índice -> nome
       "students": [{"cod": "123", "terms": {"2021.1": [[0, 7.5], [3, 2.0]]}}]}
    """
    course = db.query(models.Course).filter(models.Course.id == course_id).first()
    if not course:
        raise HTTPException(status_code=404, detail="Curso não encontrado")

    disciplines = (
        db.query(models.Discipline.id, models.Discipline.name)
        .filter(models.Discipline.course_id == course_id)
        .order_by(models.Discipline.name)
        .all()
    )
    index = {d.id: i for i, d in enumerate(disciplines)}

    rows = (
        db.query(models.Student.cod_pessoa, models.Grade.semester, models.Grade.discipline_id, models.Grade.grade)
        .join(models.Grade, models.Grade.student_id == models.Student.id)
        .filter(models.Student.course_id == course_id, models.Grade.grade.isnot(None))
        .all()
    )
    students = {}
    for cod, semester, discipline_id, grade in rows:
        if discipline_id not in index:
            continue
        terms = students.setdefault(cod, {})
        terms.setdefault(semester, []).append([index[discipline_id], round(float(grade), 2)])

    return {
        "course_id": course_id,
        "disciplines": [d.name for d in disciplines],
        "students": [{"cod": cod, "terms": terms} for cod, terms in students.items()],
    }


def add_cors(app) -> None:
    """
    Libera chamadas de outra origem (ex.: frontend em http://localhost:5173 sem proxy).
    Defina FRONTEND_ORIGINS="http://localhost:5173,https://scholarsafe.exemplo" no ambiente.
    allow_credentials=True é necessário porque a sessão é um cookie.
    """
    from fastapi.middleware.cors import CORSMiddleware

    origins = [o.strip() for o in os.getenv("FRONTEND_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type", "Authorization"],
    )
