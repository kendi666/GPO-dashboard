# GPO Security Posture Dashboard

A comprehensive web-based dashboard for tracking Governance, Protection, and Operation (GPO) security posture scores with role-based access control and weekly data collection.

## 📋 Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [User Roles](#user-roles)
- [Installation](#installation)
- [Database Setup](#database-setup)
- [API Documentation](#api-documentation)
- [Score Calculation](#score-calculation)
- [Data Collection Workflow](#data-collection-workflow)

---

## ✨ Features

### Dashboard Features
- **Overall GPO Score** - Weighted combination of all three pillars
- **Category Breakdown** - Governance (15%), Protection (55%), Operation (30%)
- **Quarterly Trends** - Visual trend charts across quarters
- **Weekly Tracking** - Data collection every Friday 5PM
- **Status Indicators** - On-track, At-risk, Critical based on targets

### Role-Based Access
- **Super Admin** - Full system control, approve/reject requests
- **Admin** - Manage weights and targets, create requests
- **PIC (Person In Charge)** - Update assigned areas only
- **Viewer** - Read-only dashboard access

### Data Entry
- **Asset-level tracking** - Track security status per asset
- **Evidence upload** - Attach proof of compliance
- **Weekly periods** - Automatic period management
- **Audit logging** - Full traceability of changes

---

## 🏗 Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        FRONTEND (React)                         │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐       │
│  │  Login   │  │Dashboard │  │PIC Tasks │  │  Admin   │       │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘       │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                      BACKEND (Express.js)                        │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐       │
│  │   Auth   │  │  Items   │  │  Assets  │  │  Scores  │       │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘       │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                      DATABASE (PostgreSQL)                       │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐       │
│  │  Users   │  │Categories│  │  Assets  │  │  Scores  │       │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘       │
└─────────────────────────────────────────────────────────────────┘
```

---

## 👥 User Roles & Permissions

| Role | View Dashboard | Update Data | Manage Users | Approve Requests | Set Weights |
|------|:--------------:|:-----------:|:------------:|:----------------:|:-----------:|
| **Super Admin** | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Admin** | ✅ | ✅ | ❌ | ❌ | Request |
| **PIC** | ✅ | Own Areas | ❌ | ❌ | ❌ |
| **Viewer** | ✅ | ❌ | ❌ | ❌ | ❌ |

### PIC Responsibilities
Each PIC is assigned to specific items/objects:
- **Cory** → Governance (Policy Review, Cyber Framework)
- **Frank** → Server Assets IT
- **Romeo** → Server Assets BSS  
- **Roy** → Server Assets Telco

---

## 🚀 Installation

### Prerequisites
- Node.js 18+
- PostgreSQL 14+
- npm or yarn

### Backend Setup

```bash
# Navigate to backend
cd backend

# Install dependencies
npm install

# Create .env file
cat > .env << EOF
DB_HOST=localhost
DB_PORT=5432
DB_NAME=gpo_dashboard
DB_USER=postgres
DB_PASSWORD=your_password
JWT_SECRET=your-super-secret-key-change-this
PORT=3001
EOF

# Start server
npm run dev
```

### Frontend Setup

```bash
# Navigate to frontend
cd frontend

# Install dependencies
npm install

# Start development server
npm run dev
```

### Database Setup

```bash
# Connect to PostgreSQL
psql -U postgres

# Create database
CREATE DATABASE gpo_dashboard;

# Connect to database
\c gpo_dashboard

# Run schema
\i database/schema.sql

# Run seed data
\i database/seed.sql
```

---

## 📊 Database Schema

### Core Tables

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   categories    │────▶│      items      │────▶│     objects     │
├─────────────────┤     ├─────────────────┤     ├─────────────────┤
│ id              │     │ id              │     │ id              │
│ name            │     │ category_id     │     │ item_id         │
│ code            │     │ name            │     │ name            │
│ weight          │     │ weight          │     │ weight          │
└─────────────────┘     └─────────────────┘     │ target_score    │
                                                └─────────────────┘
```

### Asset Tracking

```
┌─────────────────┐     ┌─────────────────────┐
│     assets      │────▶│ asset_security_status│
├─────────────────┤     ├─────────────────────┤
│ id              │     │ asset_id            │
│ segment_id      │     │ object_id           │
│ hostname        │     │ weekly_period_id    │
│ ip_address      │     │ status              │
└─────────────────┘     │ coverage_percentage │
                        └─────────────────────┘
```

---

## 🔌 API Documentation

### Authentication

```
POST /api/auth/login
Body: { username, password }
Response: { token, user }

GET /api/auth/me
Headers: Authorization: Bearer <token>
Response: { id, username, email, role }
```

### Dashboard

```
GET /api/dashboard/summary
Response: { current, categories, trend }

GET /api/categories
Response: [{ id, name, items: [...] }]

GET /api/items/:id
Response: { id, name, objects: [...], pics: [...] }
```

### PIC Operations

```
GET /api/pic/my-assignments
Response: [{ item_id, item_name, category_name }]

GET /api/objects/:objectId/assets
Response: { object, assets: [...] }

PUT /api/assets/:assetId/security-status
Body: { objectId, weeklyPeriodId, status, coveragePercentage, notes }
```

### Admin Operations

```
GET /api/admin/requests
Query: ?status=pending
Response: [{ id, request_type, status, requester_name }]

POST /api/admin/requests
Body: { requestType, entityType, entityId, requestData, reason }

PUT /api/admin/requests/:id
Body: { status: 'approved'|'rejected', reviewNotes }
```

---

## 📈 Score Calculation

### Formula

```
Overall Score = (Governance × 0.15) + (Protection × 0.55) + (Operation × 0.30)
```

### Category Score

```
Category Score = Σ(Item Score × Item Weight)
Item Score = Σ(Object Score × Object Weight)
Object Score = (Completed Assets / Total Assets) × 100
```

### Example Calculation

```
Server Assets IT (weight: 13.75%):
├── HIPS & EDR (20%) = 91% → 18.2
├── MBSS/Hardening (20%) = 51% → 10.2
├── VA Scan (0%) = 100% → 0
├── VA Remaining (20%) = 37% → 7.4
├── Syslog (20%) = 66% → 13.2
└── CyberArk (20%) = 95% → 19.0
                          ─────
                 Total = 68.0%
```

### Status Thresholds

| Status | Condition |
|--------|-----------|
| 🟢 On-Track | Score ≥ 95% of target |
| 🟡 At-Risk | Score ≥ 80% of target |
| 🔴 Critical | Score < 80% of target |

---

## 📅 Data Collection Workflow

### Schedule

```
┌─────────────────────────────────────────────────────────────┐
│                    QUARTERLY CYCLE                          │
├─────────────────────────────────────────────────────────────┤
│  Week 1: Asset Collection (First week of each quarter)      │
│  Weekly: Status Updates (Every Friday 5PM deadline)         │
│  Monthly: Score Review                                      │
│  Quarterly: Target Review & Adjustment                      │
└─────────────────────────────────────────────────────────────┘
```

### PIC Weekly Tasks

1. **Login** to dashboard
2. **Navigate** to "My Tasks"
3. **Select** assigned area (e.g., Server Assets Telco)
4. **Update** status for each asset:
   - Not Started → In Progress → Done
5. **Upload** evidence (screenshots, reports)
6. **Submit** before Friday 5PM deadline

### Admin Workflow

1. **Review** pending requests
2. **Approve/Reject** weight changes
3. **Monitor** overall scores
4. **Generate** reports

---

## 🗂 Project Structure

```
gpo-dashboard-app/
├── database/
│   ├── schema.sql          # Database schema
│   └── seed.sql            # Initial data
├── backend/
│   ├── server.js           # Express API server
│   ├── package.json        # Dependencies
│   └── uploads/            # Evidence files
├── frontend/
│   └── src/
│       └── App.jsx         # React application
└── README.md
```

---

## 🔒 Security Features

- **JWT Authentication** - Token-based auth with 8-hour expiry
- **Password Hashing** - bcrypt with salt rounds
- **Row Level Security** - PostgreSQL RLS policies
- **Audit Logging** - All actions logged
- **Role Validation** - Server-side role checks

---

## 🔐 Authentication System

### JWT + Refresh Token Flow

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Client    │────▶│   Login     │────▶│   Server    │
│             │     │  (username/ │     │             │
│             │     │   password) │     │             │
└─────────────┘     └─────────────┘     └─────────────┘
                           │
                           ▼
            ┌──────────────────────────────┐
            │ Returns:                      │
            │ • Access Token (15 min)       │
            │ • Refresh Token (7 days)      │
            │ • User Info                   │
            └──────────────────────────────┘
                           │
         ┌─────────────────┼─────────────────┐
         ▼                 ▼                 ▼
    ┌─────────┐      ┌─────────┐      ┌─────────┐
    │  Store  │      │  Auto   │      │ Token   │
    │ Tokens  │      │ Refresh │      │ Rotation│
    │ Locally │      │ Before  │      │ (More   │
    │         │      │ Expiry  │      │ Secure) │
    └─────────┘      └─────────┘      └─────────┘
```

### Security Features

| Feature | Description |
|---------|-------------|
| **Short-lived Access Token** | 15 minutes expiry, contains user claims |
| **Long-lived Refresh Token** | 7 days expiry, cryptographically random |
| **Token Rotation** | New refresh token issued on each refresh |
| **Token Revocation** | Can revoke single or all user sessions |
| **Secure Hashing** | SHA-256 for token storage, bcrypt for passwords |
| **Algorithm** | HS512 for JWT signing |
| **Auto Refresh** | Client refreshes 1 minute before expiry |

### API Endpoints

```
POST /api/auth/login          - Login, get tokens
POST /api/auth/refresh        - Refresh access token
POST /api/auth/logout         - Revoke refresh token
POST /api/auth/logout-all     - Revoke all user sessions
POST /api/auth/change-password - Change own password
GET  /api/auth/me             - Get current user profile
```

---

## 📝 Initial Setup

### Default Super Admin

| Username | Password | Role |
|----------|----------|------|
| superadmin | admin123 | Super Admin |

⚠️ **IMPORTANT**: Change the default password immediately after first login!

### Creating Users

All users (Admin, PIC, Viewer) must be created by Super Admin through the User Management interface:

1. Login as Super Admin
2. Navigate to "Users" tab
3. Click "Add User"
4. Fill in user details and select role
5. For PIC users, assign their responsible areas

### User Roles Explained

| Role | Can Create Users | Can Manage Assignments | Can View Dashboard | Can Update Data |
|------|:----------------:|:----------------------:|:-----------------:|:---------------:|
| **Super Admin** | ✅ | ✅ | ✅ | ✅ |
| **Admin** | ❌ | ❌ (Request Only) | ✅ | ✅ |
| **PIC** | ❌ | ❌ | ✅ | Own Areas Only |
| **Viewer** | ❌ | ❌ | ✅ | ❌ |

---

## 📧 Support

For issues or feature requests, contact the Security Operations team.

---

## 📜 License

Proprietary - Internal Use Only
