# DukaanIQ ML Service (Phase 1 Foundation)

Internal Python + FastAPI service reserved for future demand forecasting, stockout-aware feature engineering, and reorder recommendations using `pandas`, `numpy`, and `scikit-learn`.

> **Important boundary:** In production, this service will be reachable only by the Node.js API over a private/authenticated channel. It must never directly mutate inventory or sales records in MongoDB.

## Setup

Python **3.13** is recommended for the broadest ML ecosystem compatibility (`statsmodels`, `lightgbm`, `xgboost`, etc.). If you use `uv`:

```bash
cd ml-service
cp .env.example .env
uv venv --python 3.13 .venv
source .venv/bin/activate
uv pip install -r requirements.txt -r requirements-dev.txt
```

Or with standard `python3.13`:

```bash
cd ml-service
cp .env.example .env
python3.13 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
```

## Run locally

```bash
uvicorn app.main:app --reload --port 8000
```

- Health check: `http://127.0.0.1:8000/health`
- Interactive API docs: `http://127.0.0.1:8000/docs`

## Quality checks

```bash
ruff check .
ruff format --check .
```
