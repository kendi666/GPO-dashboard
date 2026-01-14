# Changelog

All notable changes to the GPO Dashboard project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]

### Added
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
  - Includes setup and removal scripts
  - Logging of blocked connection attempts

- **Redis Caching** - Performance improvement
  - Categories endpoint caching (5 min TTL)
  - Graceful degradation if Redis unavailable

- **Rate Limiting** - API-level protection
  - Login endpoint: 5 attempts per 15 minutes
  - General API: 100 requests per 15 minutes
  - File uploads: 20 per hour

- **Input Validation** - express-validator integration
  - Login endpoint validation
  - Framework ready for additional endpoints

- **Database Indexes** - Performance optimization
  - 11 new indexes for common query patterns
  - Composite indexes for frequently joined tables

- **N+1 Query Fix** - Categories endpoint optimization
  - Reduced from ~300 queries to 3 parallel queries

- **Frontend Refactoring Foundation**
  - Extracted AuthContext to separate module
  - Extracted useApi hook
  - Extracted common UI components
  - Created refactoring guide for completion

### Changed
- Docker architecture now includes WAF as reverse proxy
- Frontend container no longer exposed directly (internal only)

### Security
- Row-Level Security (RLS) enforced at database level
- JWT tokens sent via Authorization header only
- File uploads validated (MIME type whitelist, 10MB limit)
- CORS restricted to configured FRONTEND_URL only

## [1.0.0] - Previous Release

### Added
- Initial GPO Dashboard implementation
- User management for Super Admin
- PIC task management
- Admin approval workflows
- Audit trail logging
- Bulk asset upload support
- Evidence file upload system
