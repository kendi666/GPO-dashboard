# GPO Dashboard - TODO List

## 🔥 URGENT - Start Tomorrow (Security Critical!)

### 1. Remove Secrets from Git (30 min)
```bash
cd /opt/gpo-dashboard
git rm --cached .env
git commit -m "Remove .env from repository"
git push
```
- [ ] Remove `.env` from git history
- [ ] Generate new DB password
- [ ] Generate new JWT_ACCESS_SECRET (use: `openssl rand -hex 64`)
- [ ] Generate new JWT_REFRESH_SECRET (use: `openssl rand -hex 64`)
- [ ] Update `.env` file with new secrets
- [ ] Restart all containers: `docker-compose down && docker-compose up -d`

### 2. Enforce Row-Level Security (1 hour)
**File:** `backend/server.js` line ~29-42

Add to `authenticateToken` middleware:
```javascript
const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Token required' });
  try {
    const decoded = jwt.verify(token, JWT_ACCESS_SECRET);
    const result = await pool.query('SELECT * FROM users WHERE id = $1 AND is_active = true', [decoded.userId]);
    if (result.rows.length === 0) return res.status(401).json({ error: 'User not found' });

    // ⚠️ ADD THIS LINE - Enforce RLS
    await pool.query('SET app.current_user_id = $1', [decoded.userId]);

    req.user = result.rows[0];
    next();
  } catch (err) {
    return res.status(403).json({ error: 'Invalid token' });
  }
};
```
- [ ] Add RLS enforcement line
- [ ] Test with different user roles
- [ ] Verify PICs can only see their assignments

### 3. Fix Token in URL (30 min)
**Files:** `frontend/src/App.jsx` lines 1197, 1688

Replace:
```javascript
// WRONG - Token in URL
window.open(`/api/evidence/download/${evidenceId}?token=${localStorage.getItem('token')}`, '_blank');
```

With:
```javascript
// CORRECT - Use fetch with Authorization header
const token = localStorage.getItem('token');
const response = await fetch(`/api/evidence/download/${evidenceId}`, {
  headers: { 'Authorization': `Bearer ${token}` }
});
const blob = await response.blob();
const url = window.URL.createObjectURL(blob);
window.open(url, '_blank');
```
- [ ] Fix line 1197
- [ ] Fix line 1688
- [ ] Test file downloads work

### 4. Secure File Uploads (2 hours)
**File:** `backend/server.js` lines 485-557

Install package:
```bash
cd backend
npm install sanitize-filename
```

Add validation:
```javascript
const sanitize = require('sanitize-filename');
const crypto = require('crypto');

// Validate MIME type
const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
if (!allowedTypes.includes(req.file.mimetype)) {
  return res.status(400).json({ error: 'Invalid file type' });
}

// Validate size (10MB max)
if (req.file.size > 10 * 1024 * 1024) {
  return res.status(400).json({ error: 'File too large (max 10MB)' });
}

// Generate random filename
const ext = path.extname(req.file.originalname);
const randomName = crypto.randomBytes(16).toString('hex') + ext;
const filePath = path.join('/app/uploads/secure/', randomName);

// Store original name for reference only
const originalName = sanitize(req.file.originalname);
```
- [ ] Add MIME type validation
- [ ] Add file size validation
- [ ] Generate random filenames
- [ ] Sanitize original filenames
- [ ] Test uploads

### 5. Fix CORS (5 min)
**File:** `backend/server.js` line 13

Change from:
```javascript
app.use(cors());
```

To:
```javascript
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true
}));
```
- [ ] Update CORS config
- [ ] Test login still works

---

## ⚡ HIGH PRIORITY (Performance - Do After Security)

### 6. Fix N+1 Query in Categories Endpoint (2 hours)
**File:** `backend/server.js` lines 261-302

Replace nested loops with single JOIN query:
```javascript
app.get('/api/categories', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        c.id as category_id, c.name as category_name, c.weight as category_weight,
        i.id as item_id, i.name as item_name, i.weight as item_weight,
        o.id as object_id, o.name as object_name, o.weight as object_weight,
        u.id as user_id, u.full_name as user_name
      FROM categories c
      LEFT JOIN items i ON c.id = i.category_id
      LEFT JOIN objects o ON i.id = o.item_id
      LEFT JOIN pic_assignments pa ON i.id = pa.item_id AND pa.is_active = true
      LEFT JOIN users u ON pa.user_id = u.id
      WHERE c.is_active = true
      ORDER BY c.sort_order, i.sort_order, o.sort_order
    `);

    // Process into tree structure
    const categoriesMap = {};
    result.rows.forEach(row => {
      // Build nested structure...
    });

    res.json(Object.values(categoriesMap));
  } catch (err) {
    res.status(500).json({ error: 'Failed' });
  }
});
```
- [ ] Replace nested queries with JOIN
- [ ] Test response format matches frontend expectations
- [ ] Measure performance improvement

### 7. Add Database Indexes (30 min)
Create: `database/add_indexes.sql`

```sql
-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_asset_security_status_weekly_period
  ON asset_security_status(weekly_period_id);

CREATE INDEX IF NOT EXISTS idx_asset_security_status_object_period
  ON asset_security_status(object_id, weekly_period_id);

CREATE INDEX IF NOT EXISTS idx_evidence_status
  ON evidence(status);

CREATE INDEX IF NOT EXISTS idx_pic_assignments_item_user
  ON pic_assignments(item_id, user_id);

CREATE INDEX IF NOT EXISTS idx_evidence_uploaded_by
  ON evidence(uploaded_by);

CREATE INDEX IF NOT EXISTS idx_audit_log_user_id
  ON audit_log(user_id, created_at DESC);
```

Run:
```bash
docker exec -i gpo-postgres psql -U gpo_user -d gpo_dashboard < database/add_indexes.sql
```
- [ ] Create SQL file
- [ ] Run indexes
- [ ] Verify with EXPLAIN ANALYZE

### 8. Implement Redis Caching (3 hours)
**Optional but highly recommended**

Add to docker-compose.yml:
```yaml
redis:
  image: redis:7-alpine
  container_name: gpo-redis
  restart: unless-stopped
  networks:
    - gpo-internal
```

Backend:
```bash
cd backend
npm install redis
```

Cache dashboard scores with 5-minute TTL.
- [ ] Add Redis to docker-compose
- [ ] Install redis package
- [ ] Cache `/api/dashboard/summary`
- [ ] Invalidate on updates

---

## 🏗️ MEDIUM PRIORITY (Architecture)

### 9. Break Up Monolithic App.jsx (1 day)
Create component structure:
```
frontend/src/
  components/
    Dashboard/
      index.jsx
      ScoreCard.jsx
      TrendChart.jsx
    UserManagement/
      index.jsx
      UserTable.jsx
      UserModal.jsx
      EditUserModal.jsx
    PICTasks/
      index.jsx
      TaskList.jsx
      AssetTable.jsx
    AuditTrail/
      index.jsx
      AuditTable.jsx
  hooks/
    useAuth.js
    useApi.js
  contexts/
    AuthContext.js
```
- [ ] Create component directories
- [ ] Extract UserManagement component
- [ ] Extract Dashboard component
- [ ] Extract PICTasks component
- [ ] Test all features still work

### 10. Add Input Validation Library (2 hours)
```bash
cd backend
npm install express-validator
```

Example:
```javascript
const { body, validationResult } = require('express-validator');

app.post('/api/users',
  authenticateToken,
  requireRole('super_admin'),
  [
    body('username').isLength({ min: 3 }).trim().escape(),
    body('email').isEmail().normalizeEmail(),
    body('password').isLength({ min: 8 }),
    body('role').isIn(['super_admin', 'admin', 'pic', 'viewer'])
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    // ... rest of code
  }
);
```
- [ ] Install express-validator
- [ ] Add validation to all POST/PUT endpoints
- [ ] Update frontend to show validation errors

### 11. Add Rate Limiting (1 hour)
```bash
cd backend
npm install express-rate-limit
```

```javascript
const rateLimit = require('express-rate-limit');

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 attempts
  message: 'Too many login attempts, please try again later'
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100
});

app.post('/api/auth/login', loginLimiter, async (req, res) => { ... });
app.use('/api/', apiLimiter);
```
- [ ] Install rate limiter
- [ ] Add to login endpoint
- [ ] Add to all API routes
- [ ] Test limits work

---

## 🐳 LOW PRIORITY (Docker/DevOps)

### 12. Fix Docker Issues
- [ ] Standardize DB username (choose gpo_user or gpowarrior)
- [ ] Add backend healthcheck to docker-compose.yml
- [ ] Update Node from 18 to 20 LTS in Dockerfile
- [ ] Add resource limits to containers
- [ ] Document environment variables

### 13. Database Maintenance
- [ ] Add audit log cleanup job (delete > 1 year old)
- [ ] Consider materialized views for scores
- [ ] Add database backup script

---

## ✅ Completed Today (2026-01-08)

- ✅ Added Edit User functionality (username, email, fullName, role)
- ✅ Added Delete User functionality with self-protection
- ✅ Enhanced PUT /api/users/:id with validation and audit logging
- ✅ Added DELETE /api/users/:id endpoint
- ✅ Added Edit button in user table
- ✅ Added Delete button with confirmation
- ✅ Created comprehensive CHANGELOG.md
- ✅ Created this TODO.md

---

## 📊 Progress Tracking

**Security Issues:** 0/5 fixed (Start here!)
**Performance Issues:** 0/3 fixed
**Architecture Issues:** 0/3 fixed
**Docker Issues:** 0/4 fixed

**Total User Management Features:** 7/7 complete ✅

---

## 🎯 Quick Wins (Can do anytime)

- [ ] Add `/api/health` endpoint for monitoring
- [ ] Add version number to API responses
- [ ] Update README with new features
- [ ] Add loading spinners to all forms
- [ ] Add success toast notifications instead of alerts
- [ ] Add keyboard shortcuts (Esc to close modals)
- [ ] Add user search/filter in user table
- [ ] Add pagination to user table (if >100 users)

---

**Last Updated:** 2026-01-08
**Priority:** Security First → Performance → Architecture → Polish
