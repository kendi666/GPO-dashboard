-- Additional performance indexes migration
-- Run this after schema.sql to add missing indexes

-- Composite index for common asset_security_status lookups
CREATE INDEX IF NOT EXISTS idx_asset_security_object_period
ON asset_security_status(object_id, weekly_period_id);

-- Index for object-level PIC assignments
CREATE INDEX IF NOT EXISTS idx_pic_object ON pic_assignments(object_id)
WHERE object_id IS NOT NULL;

-- Index for role-based user queries
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

-- Index for filtering active users (partial index for efficiency)
CREATE INDEX IF NOT EXISTS idx_users_active ON users(is_active)
WHERE is_active = true;

-- Composite index for recent audit activity queries
CREATE INDEX IF NOT EXISTS idx_audit_created_user ON audit_log(created_at DESC, user_id);

-- Index for asset hostname searches
CREATE INDEX IF NOT EXISTS idx_assets_hostname ON assets(hostname);

-- Index for evidence uploaded_by for user activity queries
CREATE INDEX IF NOT EXISTS idx_evidence_uploaded_by ON evidence(uploaded_by);

-- Index for weekly_periods date range queries
CREATE INDEX IF NOT EXISTS idx_weekly_periods_dates ON weekly_periods(start_date, end_date);

-- Composite index for quarter lookup by year/quarter
CREATE INDEX IF NOT EXISTS idx_quarters_year_quarter ON quarters(year DESC, quarter DESC);

-- Index for admin_requests created_at for recent requests
CREATE INDEX IF NOT EXISTS idx_admin_requests_created ON admin_requests(created_at DESC);
