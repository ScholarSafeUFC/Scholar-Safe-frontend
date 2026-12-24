# ScholarSafe – Frontend

Interface web do **ScholarSafe** (prevenção de evasão acadêmica – Educometrika/UFC).
Ela fica separada do [ScholarSafe-Backend](https://github.com/ScholarSafeUFC/ScholarSafe-Backend) e conversa com ele só pela API REST.

- **Stack:** Vite + JavaScript puro (sem framework) + Chart.js + fonte Manrope (self-hosted via `@fontsource-variable/manrope`, sem chamadas ao Google Fonts).
- **Layout:** menu lateral escuro agrupado (vira gaveta abaixo de 1024 px), barra superior com o título da tela e os seletores globais, e uma faixa de contexto com o semestre em análise.
- **Acompanhamento:** Visão do curso · Lista de contato · Retrospectiva.
- **Ferramentas:** Histórico de notas · Simular aluno · Validar modelo · Previsão de notas (CMF). **Dados:** Importar dados · Tabelas (ETL) · Modelos.
- **Ajuda e glossário** (rodapé do menu, atalho `?`): roteiro de uso em quatro passos, definições de escore, faixas, padrões e CMF, atalhos de teclado e uma seção para a equipe técnica. Atalho `/` leva à busca de aluno da tela. Mensagens de erro falam com o gestor; rotas, arquivos e hiperparâmetros ficam em **Detalhes técnicos**, recolhidos.

O curso, o semestre e o escore são escolhidos na barra superior e valem para todas as telas.

A identidade visual (paleta azul-marinho/teal, cartões de indicador com ícone, "Alertas para análise", "Padrões entre os alertados") segue a proposta feita no Lovable. Os blocos usam só dados reais calculados das notas, e os textos foram ajustados para manter o contraste WCAG AA e a fonte mínima de 12 px.

## Como rodar (desenvolvimento)

Pré-requisitos: Node 20 ou mais recente e o backend rodando (por padrão em `http://localhost:8000`).

```bash
cp .env.example .env      # ajuste BACKEND_URL se o backend estiver em outro endereço
npm install
npm run dev               # http://localhost:5173
```

O Vite repassa (proxy) as rotas `/api`, `/login`, `/logout`, `/docs` e `/openapi.json` para o backend. Assim o navegador vê uma única origem:

- o cookie de sessão `access_token` (httponly), gravado pelo `POST /login` do backend, funciona;
- **não é preciso configurar CORS**.

Para criar o usuário inicial, rode no backend: `python create_admin.py`. Ele cria o usuário `admin` com a senha `admin`; troque essa senha em produção.

## Produção (Docker)

```bash
# com ScholarSafe-Backend clonado ao lado desta pasta
docker compose up --build   # interface em http://localhost:8080
```

A imagem compila o frontend e o serve com Nginx, que também faz o proxy para o backend (`BACKEND_URL`, padrão `http://api:8000`). Veja [nginx/default.conf.template](nginx/default.conf.template). O `proxy_read_timeout` é de 300 s porque as predições treinam o modelo a cada chamada.

## Compatibilidade com o backend

Use o **ScholarSafe-Backend com as rotas do frontend** (`frontend_api.py` e `cmf_trajectories.py` na raiz, já incluídos no `main.py`, a partir do PR #4). Nada precisa ser copiado para o backend.

| Rota | Para quê |
|---|---|
| `GET /api/courses/{id}/trajectories` | notas do curso inteiro agrupadas por aluno e semestre, para as abas de acompanhamento |
| `GET /api/courses/{id}/cmf-scores?model_id=&scenario=` | escore "Histórico + CMF": previsões do CMF por semestre (`cmf_trajectories.py`) |
| `GET /api/me`, `GET /api/models/{id}` | usuário logado e um modelo (as demais rotas de modelos são do `main.py`) |
| `POST /api/cmf/train_persist/{id}`, `GET /api/cmf/predict_semester`, `GET /api/cmf/report_filters/{id}`, `GET /api/cmf/report_analyze` | tela CMF: treino com gravação dos fatores, previsão de um aluno e análise de turma (`cmf_passo2.py`) |
| `GET /api/uploads/status`, `POST /api/upload_alunos`, `/api/upload_enquete`, `/api/upload_enem`, `/api/upload_curriculum`, `DELETE /api/uploads/...` | contexto do CMF na tela Importar |
| CORS (`FRONTEND_ORIGINS`) | rodar o frontend em outra origem, sem proxy; não é necessário com o proxy |

Com um backend antigo, sem essas rotas, as abas de acompanhamento e a tela CMF avisam; histórico, simulação, validação e ETL continuam funcionando.

## CMF

O CMF é o do backend (`cmf_model.coupled_matrix_completion_bcd3`): completa a matriz de notas acoplada ao contexto do aluno (ALUNOS e ENEM), com os hiperparâmetros (`F`, `lambd`, `lr`, `max_iter`, `seed`...) de um modelo cadastrado em **Modelos**.

- **Importar dados → Dados para a previsão de notas**: censo de alunos (ALUNOS), enquete, notas do ENEM e a matriz curricular em PDF de cada curso. A matriz curricular define as disciplinas e a ordem dos semestres.
- **Ferramentas → Previsão de notas (CMF)**: escolha o modelo e o cenário de contexto (`ENEM_cota`, `ENEM`, `basico_cota`, `basico`), treine e grave os fatores do curso, preveja as notas de um aluno num semestre do curso e analise uma turma (médias por semestre e a média prevista do semestre seguinte). O botão **Usar no escore do acompanhamento** faz o escore "Histórico + CMF" usar o mesmo modelo e cenário.
- Se o treino divergir com os hiperparâmetros do modelo, o backend não grava nada, mantém os fatores anteriores e a tela mostra o motivo; reduza `lr` ou `F` no modelo. Nos dados de ENGCOMP e ENGCIVIL, o modelo com `F=9` diverge e o com `F=5` converge.

## Acompanhamento de permanência

As três abas principais são calculadas no navegador ([src/analytics.js](src/analytics.js)) a partir das notas. O CMF entra só se você escolher o escore **Histórico + CMF** no cabeçalho (veja abaixo).

- **Aprovou** = nota ≥ 5.
- **Não voltou** = cursou o semestre S e não tem nota em S+1. Quem volta depois estava **em interrupção**. Quem sai com quase todo o curso aprovado (85% do percentil 95 de aprovações do curso) conta como **provável conclusão**, não como saída.
- **Padrão de trajetória**, lido no semestre: persistente, queda recente, em piora, sem histórico, voltou de interrupção ou estável.
- **Escore**: taxa de alunos que, nos semestres anteriores do mesmo curso, estavam na mesma situação (faixa de aprovação × etapa no curso × padrão) e não voltaram. A taxa é suavizada pelos níveis acima quando há poucos casos. Só entram semestres cujo desfecho já era conhecido no fechamento de S, por isso a **Retrospectiva** mostra o que a lista teria pego sem olhar o futuro.
- **Escore com CMF** (opcional, campo **Escore** do cabeçalho): para cada semestre S, o backend treina o CMF (o mesmo da tela CMF, com o modelo e o cenário escolhidos lá) só com as notas lançadas até S e guarda, para cada aluno que cursou S, a média prevista nas disciplinas que ele ainda não aprovou (`cmf_trajectories.py` no backend). A faixa dessa média (< 5, 5 a 6,4, ≥ 6,5) vira o nível mais fino do escore, suavizado pela taxa sem o CMF. O treino usa a semente do modelo (ou 0), leva de segundos a cerca de um minuto por curso, roda em segundo plano uma vez por versão das notas, do contexto e do modelo, e fica guardado em `data/cmf_cache/` no backend. A **Retrospectiva** compara a captura do histórico, do histórico + CMF e do CMF sozinho, e mostra o modelo usado.
- **Faixas** por posição no curso: muito alto (10% de maior escore), alto (até 20%, a lista padrão), moderado (até 50%) e baixo.
- **Lista de contato**: capacidade ajustável, filtros, painel com a trajetória do aluno, exportação em CSV e marcação de contato. As marcações ficam no `localStorage` do navegador, porque o backend ainda não tem onde guardá-las.
- Escolher um **semestre já fechado** no cabeçalho mostra o desfecho de cada aluno. Serve para conferir a lista.

## Decisões de interface

Elas seguem as heurísticas de Nielsen e o WCAG 2.1 AA.

**Visibilidade do estado do sistema**
- Predições levam cerca de 30 s porque o backend re-treina o CMF a cada chamada. Durante a espera a tela mostra o tempo decorrido, uma barra de progresso e um botão **Cancelar**.
- Toasts confirmam cada ação concluída.
- Cada consulta tem estados de carregando, vazio e erro.

**Linguagem do usuário**
- "Código do aluno", "Semestre a ocultar" e "Situação acertada" substituem termos técnicos como `student_id`.
- Notas e percentuais aparecem no formato pt-BR (`6,44`, `27,0%`).

**Prevenção de erros**
- A simulação usa seletores de disciplina vindos do curso, no lugar do JSON digitado à mão da versão anterior. Uma disciplina já usada não pode ser repetida, e a nota é validada entre 0 e 10.
- O semestre é validado no formato `AAAA.S`.
- Excluir uma importação apaga **o curso inteiro**. Por isso a confirmação explica o impacto e exige digitar o código do curso.
- Processar o ETL substitui as tabelas anteriores, e a interface pede confirmação antes.

**Reconhecimento em vez de memorização**
- O curso escolhido é lembrado entre as telas, e um curso único é selecionado automaticamente.
- A tela Início mostra os próximos passos do fluxo: importar, depois consultar, depois simular.

**Leitura dos resultados**
- Cada nota tem cor e rótulo textual: ≥ 7 aprovação, 4 a 6,9 avaliação final, < 4 reprovação.
- O risco é classificado em baixo, moderado ou alto.
- A validação mostra MAE, RMSE e a taxa de acerto de situação, calculados no navegador.
- As previsões vêm ordenadas da menor para a maior.

**Acessibilidade**
- Navegação completa por teclado, link "Ir para o conteúdo" e foco movido para o título a cada troca de tela.
- Diálogos usam `<dialog>` nativo.
- Rótulos e erros dos campos estão associados por `aria-describedby`.
- Gráficos têm descrição textual e uma tabela equivalente.
- Há tema claro e escuro, respeito a `prefers-reduced-motion` e layout responsivo (abas roláveis e cabeçalho não fixo no celular).
- As cores das situações das turmas foram validadas para daltonismo nos dois temas, e cada barra tem legenda e tabela equivalente.

**Segurança da interface**
- Todo texto vindo da API é inserido com `textContent`. O original usava `innerHTML`, o que permitia XSS por nomes de arquivo e de disciplinas.

## Estrutura

```
src/
  main.js          menu lateral, barra superior (curso/semestre/escore), faixa de contexto, roteador (hash), sessão, tema
  analytics.js     indicadores de permanência (sem DOM): padrões, saídas, escore, retrospectiva
  course-data.js   cache das trajetórias por curso, semestre escolhido, contatos marcados
  acomp.js         peças das abas de acompanhamento (indicadores, selos, avisos)
  api.js           cliente da API (cookie de sessão, mensagens de erro amigáveis)
  ui.js            componentes: campos, alertas, diálogos, toasts, dropzone, formatação
  charts.js        gráfico de barras de notas (Chart.js) com cores do tema
  styles.css       tokens de design (claro/escuro) e componentes
  pages/           uma tela por arquivo
nginx/             configuração de produção
```

## Pontos de atenção no backend

Estes itens foram encontrados na análise e não foram alterados aqui:

- `SECRET_KEY` do JWT está fixa no código (`auth.py`). Mova-a para variável de ambiente.
- `POST /api/users` é público: qualquer pessoa pode criar contas.
- `/api/history`, `/api/courses`, `/api/imports`, `/api/predict/*` e `/api/students` não exigem login.
- `predict/compare` recebe `student_id` como inteiro e o compara com `Cod_Pessoa`. Códigos com zero à esquerda falham, e a interface avisa quando isso acontece.
- `model_id` é ignorado nas predições (usa sempre o CMF), e o modelo é re-treinado a cada requisição, por isso leva cerca de 30 s.
- O dashboard antigo aponta para uma rota do Swagger que não existe (`predict_api_predict__model_id__post`).
