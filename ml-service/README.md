# DukaanIQ ML Service (Phase 1 Foundation)

Internal Python + FastAPI service reserved for future demand forecasting, stockout-aware feature engineering, and reorder recommendations using `pandas`, `numpy`, and `scikit-learn`.

> **Important boundary:** In production, this service will be reachable only by the Node.js API over a private/authenticated channel. It must never directly mutate inventory or sales records in MongoDB.

## Setup

```bash
cd ml-service
cp .env.example .env
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt -r requirements-dev.txt
```

> **Note on Python version:** Python 3.11–3.13 has the widest pre-built wheel support for `pandas`, `numpy`, and `scikit-learn`. If you are on Python 3.14 and a binary wheel is unavailable for a specific ML dependency, use Python 3.12 or 3.13 for `.venv`.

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
