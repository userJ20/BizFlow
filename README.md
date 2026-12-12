# BizFlow

**A secure, offline-capable business management system for diamond trading operations.**

BizFlow is a private business management platform designed to manage diamond trading, financial records, business transactions, and operational activities through a centralized system.

The application is designed around a laptop-hosted primary database, with secure remote access from other devices.

---

## 1. Project Overview

BizFlow aims to provide a centralized platform for:

- Diamond trading and transaction management
- Customer and supplier management
- Financial records and ledgers
- Brokerage and commission tracking
- Weight-loss reconciliation
- Jewellery purchases, costing, and sales
- Other profits and external investments
- Business documents and attachments
- Calendar events and reminders
- Business dashboards and reports

## 2. System Architecture

The owner's office laptop acts as the primary server and source of truth for business data.

```text
              User Devices
       ┌──────────┬──────────┐
       │ Desktop  │  Mobile  │
       │ Browser  │   PWA    │
       └──────────┴──────────┘
                  │
             HTTPS Access
                  │
           Cloudflare Tunnel
                  │
        ┌─────────────────────┐
        │ Owner's Office      │
        │ Laptop              │
        │                     │
        │  FastAPI Backend    │
        │  PostgreSQL         │
        │  Document Storage   │
        └─────────────────────┘
```

### Key architectural decisions

- The office laptop hosts the primary database.
- Remote devices communicate securely over HTTPS.
- Database ports are not exposed publicly.
- Cloudflare Tunnel provides secure remote connectivity.
- Mobile devices will support offline transaction entry.
- Pending offline transactions will synchronize when connectivity returns.
- Idempotency protection will prevent duplicate submissions.

## 3. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Styling | Tailwind CSS |
| Backend | Python, FastAPI |
| Database | PostgreSQL 16 |
| ORM | SQLAlchemy |
| Migrations | Alembic |
| Validation | Pydantic |
| Database Driver | pg8000 |
| Authentication | Google OAuth 2.0 / OIDC (planned) |
| Remote Access | Cloudflare Tunnel |
| Offline Storage | IndexedDB (planned) |

## 4. Repository Structure

```text
BizFlow/
│
├── frontend/
│
├── backend/
│   ├── app/
│   │   ├── api/
│   │   ├── core/
│   │   │   └── config.py
│   │   ├── db/
│   │   │   ├── base.py
│   │   │   └── session.py
│   │   ├── models/
│   │   │   ├── owner.py
│   │   │   ├── customer.py
│   │   │   └── supplier.py
│   │   ├── schemas/
│   │   ├── services/
│   │   └── main.py
│   │
│   ├── alembic/
│   │   └── versions/
│   │
│   ├── alembic.ini
│   ├── docker-compose.yml
│   └── requirements.txt
│
├── .gitignore
└── README.md
```

## 5. Current Development Status

### Backend Foundation

- [x] FastAPI application initialized
- [x] PostgreSQL 16 configured
- [x] Database connection established
- [x] SQLAlchemy configured
- [x] Alembic initialized
- [x] Initial database migration created and applied
- [x] Owner model created
- [x] Customer model created
- [x] Supplier model created
- [ ] Pydantic schemas
- [ ] API CRUD endpoints
- [ ] Authentication and authorization
- [ ] Automated backend tests

### Planned Development

- [ ] Trading management
- [ ] Weight-loss reconciliation
- [ ] Brokerage management
- [ ] Jewellery management
- [ ] Other Profits
- [ ] Financial ledgers
- [ ] Dashboard and reports
- [ ] Offline transaction synchronization
- [ ] Google Calendar integration
- [ ] Document management
- [ ] Backup and recovery

## 6. Local Development Setup

### Prerequisites

- Python 3.12+
- Docker Desktop
- Node.js (for frontend development)
- Git

### Backend Setup

Navigate to the backend directory:

```powershell
cd backend
```

Create a virtual environment:

```powershell
python -m venv .venv
```

Activate it:

```powershell
.\.venv\Scripts\Activate.ps1
```

Install dependencies:

```powershell
pip install -r requirements.txt
```

### Environment Configuration

Create a `.env` file inside the `backend` directory.

```env
POSTGRES_DB=bizflow
POSTGRES_USER=bizflow_app
POSTGRES_PASSWORD=your_secure_password
```

Never commit `.env` files or production credentials to GitHub.

### Start PostgreSQL

From the backend directory:

```powershell
docker compose up -d
```

### Apply Database Migrations

```powershell
python -m alembic upgrade head
```

### Start FastAPI

```powershell
uvicorn app.main:app --reload
```

The API will be available at:

- API: `http://127.0.0.1:8000`
- Health check: `http://127.0.0.1:8000/health`
- Swagger documentation: `http://127.0.0.1:8000/docs`

## 7. Database Management

BizFlow uses PostgreSQL as its primary database.

Current database configuration:

| Setting | Value |
|---|---|
| Database | bizflow |
| Database user | bizflow_app |
| PostgreSQL version | 16 |
| Host | 127.0.0.1 |
| Port | 5433 |
| Container | bizflow-db |

Database schema changes are managed through Alembic migrations.

Generate a migration:

```powershell
python -m alembic revision --autogenerate -m "migration_description"
```

Apply migrations:

```powershell
python -m alembic upgrade head
```

Check the current migration:

```powershell
python -m alembic current
```

## 8. Security Principles

- Private, owner-controlled application.
- Google-based owner authentication is planned.
- No public user registration.
- Secure HTTPS communication.
- PostgreSQL is not publicly exposed.
- Environment variables for secrets and credentials.
- Database backups and recovery procedures.
- Offline synchronization with duplicate-submission protection.

## 9. Development Philosophy

BizFlow is being developed incrementally.

Core principles:

1. Preserve existing working functionality.
2. Make small, testable changes.
3. Keep business logic separate from API routes.
4. Maintain a single source of truth for business data.
5. Prioritize data integrity and security.
6. Avoid unnecessary dependencies and rewrites.

## 10. Project Repository

GitHub: [userJ20/BizFlow](https://github.com/userJ20/BizFlow)

**Project status:** Active Development

**Current milestone:** Backend Foundation