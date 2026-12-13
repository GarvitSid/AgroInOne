# 🌾 AgroInOne

**A full-stack agricultural platform bringing proactive crop advisory, harvest yield forecasting, government schemes, and farmer support together in one unified ecosystem.**

## [Live Deployment](https://agroinone-main.onrender.com/)

![Version](https://img.shields.io/badge/version-0.6.0-blue.svg)
![Tests](https://img.shields.io/badge/tests-32%20passed%20%2F%200%20failed-brightgreen.svg)
![Architecture](https://img.shields.io/badge/ML%20Pipeline-Two--Stage%20Chained%20AI-orange.svg)
![Node.js](https://img.shields.io/badge/Node.js-Express%20v4.21-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Build-Vite%205.4-646CFF?logo=vite&logoColor=white)
![Flask](https://img.shields.io/badge/ML%20Server-Flask-000000?logo=flask&logoColor=white)
![scikit-learn](https://img.shields.io/badge/ML-scikit--learn-F7931E?logo=scikitlearn&logoColor=white)
![Supabase](https://img.shields.io/badge/Database-Supabase%20PostgreSQL-3ECF8E?logo=supabase&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green.svg)

---

## Table of Contents

- [About the Project](#about-the-project)
- [Key Features](#key-features)
  - [Two-Stage Proactive Agricultural Advisory](#-two-stage-proactive-agricultural-advisory)
  - [ML Parameters & Model Validation](#-ml-parameters--model-validation)
  - [Government Schemes Directory](#-government-schemes-directory)
  - [Farmer Support Helpdesk](#-farmer-support-helpdesk)
  - [Authentication & Account Security](#-authentication--account-security)
- [System Architecture](#system-architecture)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Installation](#installation)
  - [Environment Variables](#environment-variables)
  - [Database Seeding](#database-seeding)
  - [Training the Machine Learning Pipeline](#training-the-machine-learning-pipeline)
  - [Running Locally](#running-locally)
- [API Reference](#api-reference)
  - [Express Backend Gateway (:5000/api)](#backend-gateway--http-localhost-5000-api)
  - [Flask ML Microservice (:5001)](#flask-ml-microservice--http-localhost-5001)
- [Automated Testing](#automated-testing)
- [Building for Production](#building-for-production)
- [Docker & Containerization](#docker--containerization)
- [Technical Documentation Sitemap](#technical-documentation-sitemap)
- [Contributing](#contributing)

---

## About the Project

**AgroInOne** is a full-stack, enterprise-grade agricultural advisory and management platform designed to empower farmers, agronomists, and agricultural stakeholders through intelligent decision-support tools.

Historically, agricultural yield calculators operated **reactively**: a user had to guess or manually specify a crop and location, and the software calculated estimated output. However, relying strictly on geographic historical averages ignores soil degradation, nutrient depletion, and changing meteorological patterns.

In **`v0.3.0`**, AgroInOne moves to a **proactive agricultural advisory system**:
1. **Soil & Climate Telemetry Ingestion**: Farmers enter or load 11 real-world parameters ($N, P, K$, pH, Temperature, Humidity, Rainfall, State, District, Season, Year, Area).
2. **Chained Two-Stage Machine Learning Engine**: 
   - **Stage 1 (Agronomic Classifier)** diagnoses the biologically optimal crop based on soil chemistry and weather.
   - **Stage 2 (Harvest Forecaster)** translates the crop across dataset taxonomies and forecasts anticipated yield ($\text{Tonnes/Hectare}$) and total production ($\text{Tonnes}$).
3. **Dual Visual Cards & Transparency**: Delivers instant visual confidence meters, agronomic rationale explanations, complete telemetry audit matrices, and graceful degradation fallback handling.

---

## Key Features

### 🌾 Two-Stage Proactive Agricultural Advisory
- **11-Parameter Input Pipeline**:
  - **Soil Chemistry**: Available Nitrogen ($N$, $0\text{--}140$ kg/ha), Phosphorus ($P$, $5\text{--}145$ kg/ha), Potassium ($K$, $5\text{--}205$ kg/ha), Soil pH ($0.0\text{--}14.0$).
  - **Climate & Weather**: Ambient Temperature ($^\circ\text{C}$), Relative Humidity ($0\text{--}100\%$), Seasonal Rainfall ($\text{mm}$).
  - **Farm Logistics**: State (`33`), State-filtered District (`652` state-district pairs), Season (`6`), Crop Year (`1997–2015` clamped), Area ($\text{ha} > 0$).
- **Stage 1 Calibrated Classifier + Regional Bridge**: `CalibratedClassifierCV(RandomForestClassifier)` blended with Gaussian RBF affinity filters out Stage-2-unsupported crops (`Apple`, `Watermelon`, `Muskmelon`), constrains recommendations by `(State, Season)` historical feasibility, suppresses `< 1%` tie noise, and flags out-of-distribution (OOD) telemetry.
- **Stage 2 Direct Yield Forecaster**: `TargetEncoder` + `TransformedTargetRegressor(HistGradientBoostingRegressor, log1p/expm1)` forecasts area-invariant yield ($\text{t/ha}$) and scales `Yield × Area`, batch-scoring top `≤ 3` alternatives and tagging provenance (`district_season`, `state_season`, `state_only`, `extrapolated`).
- **Interactive Advisory UI**: One-click `⚡ Fill Sample Telemetry (Punjab Rice)`, clickable yield-backed alternative pills, clickable `Top Historical Staples` shortcuts (surfacing `Wheat`, `Rapeseed &Mustard`, etc. absent from Stage 1), OOD/support banners, Manual Override precedence, and print export.

### 🧪 ML Parameters & Model Validation

| Component | Configuration & Hyperparameters | Data / Bounds | Verified Metrics |
|---|---|---|---|
| **Stage 1 (`crop_recommender_v1.joblib`)** | `CalibratedClassifierCV` (`method='sigmoid'`, `cv=5`, `5` folds × `100` trees) over `RandomForestClassifier(n_estimators=100, max_depth=16, min_samples_split=2, min_samples_leaf=1, max_features='sqrt', criterion='gini', random_state=42)` | `Crop_recommendation.csv` (`2,200` rows, `22` classes; `N 0–140`, `P 5–145`, `K 5–205`, `T 8.8–43.7°C`, `H 14.3–100%`, `pH 3.5–9.9`, `Rain 20.2–298.6 mm`) | **Calibrated Test Acc:** `99.32%`<br>**Base 5-Fold CV:** `99.50% (±0.27%)`<br>**Full Sanity Log-Loss:** `0.0552` |
| **Hybrid Scoring & OOD Rules (`app.py`)** | `score = 0.75 * RF_proba + 0.25 * norm(exp(-0.5 * z_rms² / 9.0))`; runner-up cutoff `>= 1%` (`k <= 3`); `(State, Season)` → `state_fallback` → `global_fallback` | Strict `HTTP 400` bounds (`N/P/K/Rain >= 0`, `pH 0–14`, `H 0–100`, `Area > 0`); OOD alert when `z_rms > 3.5` or inputs exceed bounds (`+10/-5` nutrients/rain, `+2/-1` climate) | **22/22** raw centroids pass; **19/19** supported + **3/3** filtered cleanly via `/predict/recommend` |
| **Stage 2 (`crop_model_v1.joblib`)** | `ColumnTransformer(TargetEncoder(cv=5 KFold, smooth='auto') + Year)` → `TransformedTargetRegressor(HistGradientBoostingRegressor(max_iter=200, max_depth=10, learning_rate=0.08, max_leaf_nodes=31, min_samples_leaf=20, max_bins=255, random_state=42), log1p/expm1)` | `crop_data.csv` (`235,563` rows, `1997–2015`, `33` states, `646` districts, `100` crops, `6` seasons); Coconut nuts (`×0.00125`), Jute bales (`×0.18` where `Yield > 4.0`), `Paddy→Rice`, `Lentil→Masoor` | **80/20 Test R²:** `0.8833`<br>**Test MAE:** `1.213 t/ha`<br>**Test RMSE:** `4.147 t/ha`<br>**Binary:** `736.0 KB` |

### 📜 Government Schemes Directory
- Filterable repository of state-specific and national agricultural subsidy schemes.
- Dynamic state derivation with fallback to "All India" assistance programs.
- Direct links to official application portals and eligibility guidelines.

### 🆘 Farmer Support Helpdesk
- Searchable agricultural support articles with real-time text and category filtering.
- Direct contact details, department helpline numbers, and official documentation links.

### 🔐 Authentication & Account Security
- Email/password user registration and login with JSON Web Tokens (JWT).
- Secure password hashing with salt rounds via `bcryptjs`.
- Strict validation: email format, minimum 8 characters, number/special character requirements.
- Protected routes on both frontend (`ProtectedRoute`) and backend (`authMiddleware`).
- Comprehensive error handling for duplicate accounts (`409 Conflict`), malformed headers, and token expiration (`TOKEN_EXPIRED`).
---

## System Architecture

```mermaid
flowchart TD
    subgraph Client["Frontend Client (React 18 / Vite :5173)"]
        UI["Diagnostic 3-Section Form\n(Logistics + Soil Telemetry + Climate Telemetry)"]
        DualCard["Dual-Result Visual Cards\n(Stage 1 Recommender + Stage 2 Forecaster)"]
    end

    subgraph Gateway["Node.js / Express API Gateway (:5000)"]
        ProxyCrop["POST /api/predict/crop"]
        ProxyRec["POST /api/predict/recommend"]
        AuthRoutes["/api/auth/* (JWT + bcryptjs)"]
        DataRoutes["/api/schemes, /api/helpdesk"]
    end

    subgraph Database["Database Tier (Supabase)"]
        DB[(PostgreSQL\nUsers, Schemes, Helpdesk)]
    end

    subgraph MLService["Flask ML Microservice (:5001)"]
        Validator["Biochemical & Physical Input Validator\n(0 <= pH <= 14, N,P,K >= 0, Humidity 0-100%, Area > 0)"]
        
        subgraph Stage1["Stage 1: Calibrated Recommender + OOD"]
            Model1["CalibratedClassifierCV (RandomForest)\nTest: 99.32% | Base CV: 99.50%"]
            M1Output["Suitability Score + Gaussian Affinity (z_rms)"]
        end

        subgraph Bridge["Canonical & Regional Filter Bridge"]
            CanonMap["Drop 0-row classes (Apple/Melons)\nFilter (State, Season) + Suppress < 1%"]
        end

        subgraph Stage2["Stage 2: Harvest Yield Forecaster"]
            Model2["TargetEncoder + HistGradientBoostingRegressor\nTest R²: 0.8833 | MAE: 1.213 t/ha (log1p/expm1)"]
            M2Output["Batched Yield (t/ha) × Area + Support Provenance"]
        end

        DualPayload["Dual-Advisory JSON Contract\n{ mode, recommended_crop, forecaster_crop, confidence, top_recommendations, forecast_support, regional_top_historical, telemetry_warnings }"]
    end

    UI -->|11-Parameter Telemetry| ProxyCrop
    ProxyCrop --> Validator
    Validator --> Stage1
    Model1 --> M1Output
    M1Output --> Bridge
    CanonMap --> Stage2
    Stage2 --> M2Output
    M1Output & M2Output --> DualPayload
    DualPayload --> DualCard
    ProxyRec --> Model1
    Gateway <--> Database
```

---

## Project Structure

```
AgroInOne/
├── backend/
│   ├── auth.js                  # JWT issuance, registration, bcrypt login, auth middleware
│   ├── db.js                    # Supabase client, schemes/helpdesk table seeders
│   ├── index.js                 # Express API server, reverse proxies, static SPA fallback
│   ├── test_suite.js            # Automated Integration Test Suite (27 tests + DB user cleanup)
│   ├── unit_tests.js            # Offline node:test Unit & Security Suite (5 mocked tests)
│   ├── package.json             # Express dependencies (v0.6.0)
│   └── data/                    # JSON data snapshots (govt_schemes.json, helpdesk_data.json, 100 crops, districts_by_state)
│
├── frontend/
│   ├── package.json             # React 18 & Vite configuration (v0.6.0)
│   ├── vite.config.js           # Vite build config
│   └── src/
│       ├── api/                 # API clients (axiosConfig timeout wrapper, predictcrop)
│       ├── components/
│       │   ├── predict/         # Predictcrop.jsx (3-part form + yield alternatives + staples), pred.css
│       │   ├── Navbar.jsx       # App navigation header (z-index 1030)
│       │   ├── SelectDropdown.jsx # Deduplicated Government Schemes browser
│       │   └── Helpdesk.jsx     # Farmer support directory
│       ├── routes/              # Page routes (Home, Schemes, Helpdesk, PredictCrop, Profile, NotFound)
│       └── App.jsx              # Client-side router + /predict redirect
│
├── ml-server/
│   ├── app.py                   # Flask server: calibrated Stage 1 -> priors filter -> batched Stage 2
│   ├── clean_data.py            # Cleans Kaggle dataset (Coconut/Jute units, 100 crops) + districts_by_state
│   ├── train_crop_recommender.py # Trains Calibrated RF Stage 1 (99.32% test / 99.50% CV) + OOD stats
│   ├── train_crop_model.py      # Trains HistGBR Yield Forecaster (R² 0.8833) + co-occurrence priors
│   ├── Crop_recommendation.csv  # 2,200 agronomic soil/climate samples (22 crops)
│   ├── crop_data.csv            # Cleaned Indian agricultural production records (235,563 rows, 100 crops)
│   ├── models/                  # Serialized .joblib models & metadata binaries
│   ├── requirements.txt         # Pinned Python dependencies (scikit-learn==1.9.1, numpy==2.5.3, pandas==3.0.6)
│   └── Dockerfile               # Production Python 3.12 WSGI gunicorn container definition
│
├── docs/
│   ├── crop-ml.md               # Technical ML architecture & two-stage pipeline specification
│   ├── progress-tracker.md      # Living execution record, version milestones, before/after diffs
│   ├── architecture.md          # Full-system design specification
│   ├── api.md                   # Complete REST endpoint documentation
│   └── auth.md                  # Security and authentication guide
│
└── docker-compose.yml           # Multi-service orchestration configuration
```

---

## Getting Started

### Prerequisites
- **Node.js** v20+ and npm
- **Python** 3.12+ and pip (`numpy==2.5.3` requires Python `>= 3.12`)
- **Git**
- A [Supabase](https://supabase.com) PostgreSQL project with `users`, `schemes`, and `helpdesk` tables.

### Installation

Clone the repository:
```bash
git clone https://github.com/GarvitSid/AgroInOne.git
cd AgroInOne
```

Install dependencies for all three services:

```bash
# 1. Backend Dependencies
cd backend
npm install

# 2. Frontend Dependencies
cd ../frontend
npm install

# 3. Python ML Microservice
cd ../ml-server
python -m venv .venv
# Windows:
.\.venv\Scripts\activate
# Linux/macOS:
source .venv/bin/activate
pip install -r requirements.txt
```

### Environment Variables

#### `backend/.env`
```env
PORT=5000
JWT_SECRET=your-strong-production-jwt-secret
ML_SERVER_URL=http://localhost:5001
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_KEY=your-supabase-service-or-anon-key
```

#### `frontend/.env`
```env
VITE_API_URL=/api
```
*(When developing frontend with a standalone Vite dev server on port 5173, point `VITE_API_URL` to `http://localhost:5000/api`)*

### Database Seeding

The Express backend automatically verifies and seeds the `schemes` and `helpdesk` Supabase tables on boot from `backend/data/`:
- `govt_schemes.json` $\longrightarrow$ `schemes` table
- `helpdesk_data.json` $\longrightarrow$ `helpdesk` table

### Training the Machine Learning Pipeline

The serialized models and vocabulary files can be trained or regenerated using the provided scripts:

```bash
cd ml-server
# Activate virtual environment
source .venv/bin/activate    # or .\.venv\Scripts\activate on Windows

# 1. Clean dataset and generate vocabularies (state, district, districts_by_state, 100 crops, season)
python clean_data.py

# 2. Train Stage 1 Calibrated Recommender (99.32% test / 99.50% CV) + OOD profiles
python train_crop_recommender.py

# 3. Train Stage 2 Yield Forecaster (HistGBR: R² 0.8833, MAE 1.213 t/ha) + priors
python train_crop_model.py
```

### Running Locally

Launch all three services:

```bash
# Terminal 1 — Python Flask ML Microservice (Port 5001)
cd ml-server
source .venv/bin/activate    # or .\.venv\Scripts\activate
python app.py

# Terminal 2 — Node.js Express API Gateway (Port 5000)
cd backend
npm run dev

# Terminal 3 — React Vite Frontend (Port 5173 or direct via Backend Port 5000)
cd frontend
npm run dev
```

Visit **`http://localhost:5000`** (or `http://localhost:5173`).

---

## API Reference

### Backend Gateway — `http://localhost:5000/api`

| Method | Endpoint | Auth | Description |
| :--- | :--- | :---: | :--- |
| `POST` | `/api/auth/register` | — | Register a new user account with hashed password |
| `POST` | `/api/auth/login` | — | Authenticate credentials and receive a signed JWT |
| `GET` | `/api/auth/profile` | 🔒 | Retrieve current user profile (excludes password hash) |
| `GET` | `/api/schemes?state=` | — | List official schemes (filterable by state, with All-India fallback) |
| `GET` | `/api/helpdesk` | — | Retrieve farmer knowledge base articles with contact links |
| `GET` | `/api/predict/options`| — | Get synchronized vocabulary arrays for State, District, Crop, Season |
| `POST` | `/api/predict/crop` | — | **Two-Stage Chained ML Pipeline**: Ingests 11 soil, climate & logistics metrics; returns dual recommendation & yield forecast |
| `POST` | `/api/predict/recommend`| — | **Standalone Recommender**: Ingests 7 soil/climate metrics; returns optimal crop & confidence |
| `GET` | `/health`, `/api/health`| — | Service health check |

### Flask ML Microservice — `http://localhost:5001`

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/predict/crop` | Two-stage chained pipeline + `manual_override` mode returning `{ mode, recommended_crop, forecaster_crop, confidence, top_recommendations, yield_tonnes_per_hectare, production_tonnes, forecast_support, regional_top_historical, telemetry_warnings, model_year_used, year_clamped }`. |
| `POST` | `/predict/recommend` | Calibrated Stage 1 classifier + OOD check returning top `<= 3` Stage-2-compatible crop suggestions (optionally filtered by `selected_state` / `selected_season`). |
| `GET` | `/health` | Microservice liveness and health endpoint. |

---

## Automated Testing

AgroInOne uses a layered verification strategy across offline security tests, full-stack integration assertions, and ML model checks:

| Layer | Command | Coverage & Verified Results |
|---|---|---|
| **Offline Gateway & Security Tests** | `cd backend && npm run test:unit` | **5/5 passing** (`node:test`, secretless): `helmet` headers, `?state=` PostgREST filter sanitization, `/api/predict/options`, `504` ML timeout, `/api/me` DB parity, `TOKEN_EXPIRED`, and `429` rate limits. |
| **Live Full-Stack Integration Suite** | `cd backend && npm test` | **27 assertions** covering `/health`, Schemes (`Eligibility_Criteria`, `?state=` filter), Helpdesk, `districts_by_state`, Crop ML validations (`400` rejections, two-stage, manual override precedence), Auth (`400/401/409/JWT`), and synthetic test-user cleanup. |
| **ML Parameters & Scenario Suite** | `python -W error::UserWarning` (`verify_ml.py` / `test_all_ml.py`) | **Zero warnings**: `12/12` HTTP `400` boundary checks, `22/22` raw Stage-1 centroids (`19/19` supported + `3/3` filtered cleanly), `1/10/100 ha` yield invariance (`3.57 t/ha`), year clamping (`1990→1997`, `2026→2015`), and `19` cross-region / weather / soil scenarios verified. |

---

## Building for Production

Compile the optimized client bundle:
```bash
cd frontend
npm run build
```

The Express API gateway (`backend/index.js`) automatically serves production assets from `frontend/dist` with SPA route fallback to `index.html`.

Run the production server:
```bash
cd backend
npm start
```

---

## Docker & Containerization

The repository includes enterprise multi-container orchestration definitions via `docker-compose.yml`:

```bash
# Build and start all services in detached mode
docker-compose up --build -d

# Verify service health status
docker-compose ps

# View unified application logs
docker-compose logs -f
```

### Architecture in Docker
1. **Frontend (`:3000`)**: Multi-stage production build (`node:18-alpine` builder $\rightarrow$ `nginx:alpine`). Nginx serves optimized SPA assets with client-side routing fallback (`try_files $uri $uri/ /index.html;`) and reverse-proxies `/api/` calls directly to the backend container without CORS issues.
2. **Backend Gateway (`:5000`)**: Lightweight `node:18-alpine` container running Express. Automatically ingests Supabase credentials from `./backend/.env`, runs cryptographic JWT authentication, and reverse-proxies ML prediction requests.
3. **ML Microservice (`:5001`)**: Hardened `python:3.12-slim` container running `gunicorn` (multi-threaded production WSGI) under an unprivileged user (`appuser`). Pre-loads calibrated Stage-1 and HistGBR Stage-2 models for zero-latency inference.

### Standalone Container Builds
Each microservice can also be built and run independently:

```bash
# 1. Frontend Client
cd frontend
docker build -t agroinone-frontend .
docker run -p 3000:3000 agroinone-frontend

# 2. Backend Gateway
cd backend
docker build -t agroinone-backend .
docker run -p 5000:5000 --env-file .env agroinone-backend

# 3. ML Microservice
cd ml-server
docker build -t agroinone-ml .
docker run -p 5001:5001 agroinone-ml
```

---

## Technical Documentation Sitemap

For in-depth architecture, code walk-throughs, and execution audit records, explore our technical documentation:

- [docs/crop-ml.md](docs/crop-ml.md) — Two-Stage Machine Learning Pipeline, canonical dictionary mapping, and model metrics.
- [docs/progress-tracker.md](docs/progress-tracker.md) — Living execution record with before/after comparison tables across all release milestones.
- [docs/architecture.md](docs/architecture.md) — Comprehensive system architecture and data models.
- [docs/api.md](docs/api.md) — Complete REST API contract and JSON schemas.
- [docs/auth.md](docs/auth.md) — Authentication flow, JWT lifecycle, and cryptographic hashing.
- [docs/bug-investigation.md](docs/bug-investigation.md) — Bug investigation ledger across backend, ML, and UI.

*(Note: `docs/` is ignored in `.gitignore` locally unless tracked selectively.)*

---

## Contributing

1. Fork the project repository.
2. Create a feature branch (`git checkout -b feat/your-feature-name`).
3. Commit changes with conventional commits (`git commit -m 'feat: description'`).
4. Ensure offline unit tests pass (`npm run test:unit` in `backend/`) and integration tests pass (`npm test` when connected to Supabase/ML).
5. Push branch (`git push origin feat/your-feature-name`).
6. Open a Pull Request.

---

**Built with pride for sustainable and intelligent agriculture.**
