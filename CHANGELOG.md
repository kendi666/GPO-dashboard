# Changelog

All notable changes to the GPO Dashboard project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

---

## [1.4.0] - 2026-01-14

### Added - User Profile & MFA
- **User Profile Page** - New profile management interface
  - View account details and login history
  - Change password with validation
  - Change email with password confirmation
  - View active sessions count
  - Logout from all devices

- **Multi-Factor Authentication (MFA)** - TOTP-based 2FA
  - Setup with QR code for authenticator apps (Google Authenticator, Authy, etc.)
  - Backup codes for account recovery (10 one-time codes)
  - MFA verification during login
  - Enable/disable MFA with password + code verification
  - Regenerate backup codes

- **Login History Tracking**
  - Track login attempts (success, failed, mfa_required, mfa_failed)
  - Record IP address and user agent
  - Display recent login activity in profile

### Database Changes
- Added `mfa_secret`, `mfa_enabled`, `mfa_backup_codes`, `mfa_verified_at` to users table
- Added `login_history` table for tracking login attempts
- Added `email_change_requests` table for email verification flow

---

## [1.3.0] - 2026-01-14

### Added - Security Hardening
- **WAF (Web Application Firewall)** - OWASP ModSecurity with Core Rule Set
  - SQL Injection protection
  - XSS (Cross-Site Scripting) protection
  - Path traversal protection
  - Security headers (CSP, X-Frame-Options, X-Content-Type-Options, etc.)
  - Rate limiting at WAF level (10 req/s general, 1 req/s login)
  - Audit logging for security events
  - Blocked malicious user agents (scanners, bots)

- **iptables Firewall Rules** - Network-level access restriction
  - Restricts web application (port 8080) to 202.152.255.0/24 only
  - Does NOT affect SSH or other services
  - Includes setup and removal scripts (`security/iptables-rules.sh`)
  - Logging of blocked connection attempts

### Changed
- Docker architecture now includes WAF as reverse proxy
- Frontend container no longer exposed directly (internal only)
- Traffic flow: Internet → iptables → WAF :8080 → Frontend → Backend

---

## [1.2.0] - 2026-01-14

### Added - Performance & Architecture
- **Redis Caching** - Performance improvement
  - Categories endpoint caching (5 min TTL)
  - Graceful degradation if Redis unavailable
  - Redis service added to docker-compose

- **Rate Limiting** - API-level protection (express-rate-limit)
  - Login endpoint: 5 attempts per 15 minutes
  - General API: 100 requests per 15 minutes
  - File uploads: 20 per hour

- **Input Validation** - express-validator integration
  - Login endpoint validation
  - Framework ready for additional endpoints

- **Database Indexes** - Performance optimization (`database/add_indexes.sql`)
  - 11 new indexes for common query patterns
  - Composite indexes for frequently joined tables

- **N+1 Query Fix** - Categories endpoint optimization
  - Reduced from ~300 queries to 3 parallel queries

- **Frontend Refactoring Foundation**
  - Extracted `contexts/AuthContext.jsx`
  - Extracted `hooks/useApi.js`
  - Extracted common UI components (`components/common/`)
  - Created `REFACTORING_GUIDE.md` for completion

---

## [1.1.0] - 2026-01-14

### Security - Critical Fixes
- **Row-Level Security (RLS)** enforced at database level
- **JWT tokens** sent via Authorization header only (not in URL)
- **File uploads** validated with MIME type whitelist and 10MB limit
- **CORS** restricted to configured FRONTEND_URL only
- **.env files** properly excluded from git

---

## [1.0.0] - Initial Release

### Added
- Initial GPO Dashboard implementation
- User management for Super Admin
- PIC task management
- Admin approval workflows
- Audit trail logging
- Bulk asset upload support
- Evidence file upload system
- JWT authentication with refresh tokens
- Role-based access control (super_admin, admin, pic, viewer)
