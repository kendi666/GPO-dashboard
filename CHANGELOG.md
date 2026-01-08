# GPO Dashboard - Changelog

## [Unreleased] - 2026-01-08

### ✨ Added - User Management Features

#### Backend (`backend/server.js`)
- **Enhanced PUT `/api/users/:id` endpoint (lines 162-211)**
  - Added username editing capability (previously username was not editable)
  - Added duplicate checking for username and email before updates
  - Added role validation to prevent invalid roles
  - Added comprehensive audit logging for all user updates
  - Added better error messages with specific error codes (23505 for duplicates)
  - Improved error handling with detailed logging

- **New DELETE `/api/users/:id` endpoint (lines 225-251)**
  - Complete user deletion functionality
  - Self-deletion protection (users cannot delete their own account)
  - Audit logging for deletion tracking
  - Cascade handling for related records (pic_assignments, refresh_tokens, etc.)
  - User existence validation before deletion
  - Comprehensive error handling

- **Enhanced POST `/api/users/:id/reset-password` endpoint (line 217)**
  - Added audit logging for password reset operations
  - Better error handling with specific error messages

#### Frontend (`frontend/src/App.jsx`)
- **New state variables (lines 603-612)**
  - `showEditModal` - Controls edit modal visibility
  - `editFormData` - Manages edit form state (username, email, fullName, role)

- **New handler functions (lines 707-751)**
  - `openEditModal(user)` - Opens edit modal with pre-filled user data
  - `handleEditUser(e)` - Submits user updates via API
  - `handleDeleteUser(userId, username)` - Deletes user with confirmation dialog

- **Enhanced Actions column in user table (lines 834-863)**
  - Added "Edit" button with tooltip
  - Added "Delete" button with tooltip
  - Improved layout with flex-wrap for better button arrangement
  - All existing buttons retained (Activate/Deactivate, Reset PWD)

- **New Edit User Modal (lines 972-1040)**
  - Full form for editing username, email, full name, and role
  - Input validation (required fields, email format)
  - Error display for API errors
  - Informational note about managing PIC assignments separately
  - Consistent dark theme UI design
  - Cancel and Update buttons

### 🔧 Modified Files
1. `/opt/gpo-dashboard/backend/server.js` - User management endpoints enhanced
2. `/opt/gpo-dashboard/frontend/src/App.jsx` - User management UI enhanced

### 📋 Super Admin Capabilities (Complete)
Super Admin can now perform all user management operations:
- ✅ Create users (Admin, PIC, Viewer, Super Admin roles)
- ✅ Edit users (username, email, full name, role)
- ✅ Delete users (with confirmation and self-protection)
- ✅ Activate/Deactivate user accounts
- ✅ Reset passwords for any user
- ✅ Manage PIC assignments (add/remove items)
- ✅ View all users with details and assignments
- ✅ Track all changes via audit logs

### 🔐 Security Features
- Duplicate username/email validation
- Role validation (only valid roles: super_admin, admin, pic, viewer)
- Self-deletion prevention (users cannot delete themselves)
- Password length validation (minimum 8 characters)
- Email format validation
- Comprehensive audit logging for all user operations
- Super Admin role required for all user management operations

---

## 🚧 TODO - Priority Issues Identified

### 🔴 CRITICAL - Security Issues (DO FIRST!)

1. **Exposed Secrets in Git Repository**
   - Location: `.env` file (lines 3-5)
   - Issue: DB_PASSWORD, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET committed to git
   - Action Required:
     - Remove `.env` from git: `git rm --cached .env`
     - Ensure `.gitignore` contains `.env`
     - Regenerate ALL credentials (DB password, JWT secrets)
     - Update all running containers with new credentials
     - Rotate secrets in production immediately

2. **Row-Level Security (RLS) Not Enforced**
   - Location: `database/schema.sql` (lines 590-605) + `backend/server.js`
   - Issue: RLS policies defined but `app.current_user_id` never set in application code
   - Impact: Database-level security completely bypassed
   - Action Required:
     - Add `await pool.query('SET app.current_user_id = $1', [req.user.id])` in authenticateToken middleware
     - Test RLS policies are working
     - Verify users can only access their assigned data

3. **Token Exposure in URL Query Parameters**
   - Location: `frontend/src/App.jsx` (lines 1197, 1688)
   - Issue: Tokens passed as `?token=${localStorage.getItem('token')}`
   - Impact: Tokens visible in browser history, server logs, referrer headers
   - Action Required:
     - Remove token from query parameters
     - Use Authorization header with blob downloads
     - Update download endpoints to use authenticateToken middleware

4. **File Upload Vulnerabilities**
   - Location: `backend/server.js` (lines 485-557)
   - Issues:
     - No server-side MIME type validation (client MIME type can be spoofed)
     - No file size limit in code (only nginx has 10M limit)
     - No virus scanning
     - Filename not sanitized (uses originalname directly)
     - Path traversal vulnerability possible
   - Action Required:
     - Add server-side MIME type validation using file magic bytes
     - Add file size validation in code
     - Generate random filenames (crypto.randomBytes)
     - Use sanitize-filename package
     - Store files outside web root
     - Add virus scanning if possible

5. **CORS Allows All Origins**
   - Location: `backend/server.js` (line 13)
   - Issue: `app.use(cors())` allows any origin
   - Action Required:
     - Change to: `app.use(cors({ origin: process.env.FRONTEND_URL, credentials: true }))`

### ⚡ HIGH PRIORITY - Performance Issues

1. **N+1 Query Problem - Dashboard Endpoint**
   - Location: `backend/server.js` (lines 261-302)
   - Issue: `/api/categories` makes 45+ sequential database queries
   - Impact: Slow response time, high database load
   - Action Required:
     - Refactor to use single query with JOINs
     - Batch load all data in one query
     - Process results into tree structure in JavaScript

2. **User Listing N+1 Queries**
   - Location: `backend/server.js` (lines 118-141)
   - Issue: Fetches users, then queries assignments for each user in loop
   - Action Required:
     - Use LEFT JOIN to fetch users and assignments in single query
     - Group by user_id in application code

3. **Missing Database Indexes**
   - Location: `database/schema.sql`
   - Missing indexes on:
     - `asset_security_status(weekly_period_id)`
     - `asset_security_status(object_id, weekly_period_id)` composite
     - `evidence(status)`
     - `pic_assignments(item_id, user_id)` composite
   - Action Required:
     - Add CREATE INDEX statements
     - Run EXPLAIN ANALYZE on slow queries

4. **No Caching Layer**
   - Issue: Dashboard scores recalculated on every request
   - Action Required:
     - Implement Redis caching with 5-minute TTL
     - Cache dashboard summary calculations
     - Invalidate cache on data updates

### 🏗️ MEDIUM PRIORITY - Architecture Improvements

1. **Monolithic React Component**
   - Location: `frontend/src/App.jsx` (2,928 lines)
   - Issue: All features in one massive component
   - Action Required:
     - Break into separate components:
       - `components/Dashboard/`
       - `components/PICTasks/`
       - `components/AdminPanel/`
       - `components/UserManagement/`
       - `components/AuditTrail/`
     - Create custom hooks for API calls
     - Implement context providers for shared state

2. **No Input Validation Library**
   - Issue: Manual validation on every endpoint, inconsistent
   - Action Required:
     - Install express-validator or joi
     - Create validation schemas for all endpoints
     - Centralized error handling

3. **No Rate Limiting**
   - Issue: Only nginx has rate limiting, backend exposed
   - Action Required:
     - Install express-rate-limit
     - Add rate limiting middleware to all endpoints
     - Different limits for login vs other endpoints

4. **No API Versioning**
   - Issue: All endpoints at `/api/...` with no version
   - Action Required:
     - Rename all endpoints to `/api/v1/...`
     - Document API version in responses

### 🐳 Docker Configuration Issues

1. **Database User Mismatch**
   - Location: `docker-compose.yml` (line 35) vs `.env.example`
   - Issue: compose uses `gpowarrior`, .env.example uses `gpo_user`
   - Action Required:
     - Standardize on one username
     - Update docker-compose.yml
     - Update database schema if needed

2. **Missing Backend Health Check**
   - Location: `docker-compose.yml` (lines 25-46)
   - Issue: Backend service has no healthcheck
   - Action Required:
     - Add healthcheck with curl to `/api/auth/me` or create `/health` endpoint

3. **Outdated Node Version**
   - Location: `backend/Dockerfile` (line 1)
   - Issue: Node 18 is out of LTS (as of Jan 2026)
   - Action Required:
     - Update to Node 20 LTS or Node 22 LTS

4. **No Resource Limits**
   - Issue: No CPU/memory limits on containers
   - Action Required:
     - Add resource limits to all services in docker-compose.yml

### 📊 Database Schema Issues

1. **Audit Log Unbounded Growth**
   - Location: `database/schema.sql` (line 292)
   - Issue: `audit_log` table has no retention policy
   - Action Required:
     - Create cleanup job to delete logs older than 1 year
     - Or implement table partitioning by date

2. **Inefficient Score Calculation Design**
   - Issue: Scores stored in separate tables, causes sync issues
   - Tables: `object_scores`, `item_scores`, `category_scores`, `overall_scores`
   - Action Required:
     - Consider using database VIEWs instead of tables
     - Or use materialized views with refresh triggers

---

## 🚀 Deployment Instructions

### To Apply Today's Changes:

```bash
cd /opt/gpo-dashboard

# Option 1: Full rebuild (recommended)
docker-compose down
docker-compose build
docker-compose up -d

# Option 2: Rebuild specific services
docker-compose up -d --build backend frontend

# Option 3: Just restart (if using volume mounts)
docker-compose restart backend frontend

# Check logs
docker-compose logs -f backend
docker-compose logs -f frontend
```

### Verify Deployment:
1. Access dashboard at `http://localhost:8080`
2. Login as Super Admin
3. Navigate to "Users" tab
4. Test: Create user, Edit user, Delete user
5. Check "Audit Trail" for logged operations

---

## 📝 Next Session Priorities

### Start Here Tomorrow:

1. **IMMEDIATE (Security):**
   - [ ] Remove `.env` from git, regenerate all secrets
   - [ ] Implement RLS enforcement in backend
   - [ ] Fix token exposure in URLs
   - [ ] Secure file uploads

2. **AFTER Security Fixed:**
   - [ ] Fix N+1 queries (categories endpoint)
   - [ ] Add database indexes
   - [ ] Implement Redis caching

3. **Then Architecture:**
   - [ ] Break up monolithic App.jsx
   - [ ] Add input validation library
   - [ ] Add rate limiting

4. **Finally:**
   - [ ] Fix Docker configuration issues
   - [ ] Add comprehensive tests
   - [ ] Update documentation

---

## 📄 Files Changed Today

### Modified:
- `backend/server.js` - Enhanced user management (lines 162-251)
- `frontend/src/App.jsx` - Added edit/delete UI (lines 603-1040)

### Created:
- `CHANGELOG.md` - This file

### No Changes Needed (Already Good):
- Database schema has proper constraints
- User creation endpoint works well
- Assignment management functional
- Audit logging infrastructure exists

---

## 🔗 Quick Reference

### API Endpoints (User Management):
```
GET    /api/users              - List all users
POST   /api/users              - Create new user
PUT    /api/users/:id          - Update user (NEW: supports username)
DELETE /api/users/:id          - Delete user (NEW)
POST   /api/users/:id/reset-password - Reset user password
POST   /api/users/:userId/assignments - Assign PIC to item
DELETE /api/users/:userId/assignments/:itemId - Remove assignment
```

### Test Users:
```
Username: superadmin
Password: admin123
Role: super_admin
```

---

## 💡 Notes

- All user operations now have comprehensive audit logging
- Frontend forms validate input before submission
- Backend validates all inputs and checks for duplicates
- Self-deletion protection prevents users from deleting themselves
- All operations require Super Admin role
- Changes are backward compatible with existing data

---

**Last Updated:** 2026-01-08 by Claude Code
**Next Review:** Tomorrow - Focus on Security Issues First!
