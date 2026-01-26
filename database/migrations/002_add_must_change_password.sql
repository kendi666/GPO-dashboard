-- Migration: Add must_change_password column to users table
-- Version: 002
-- Date: 2026-01-19
-- Description: Adds support for forced password change on first login

-- ============================================
-- 1. ADD COLUMN TO USERS TABLE
-- ============================================

ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT FALSE;

-- ============================================
-- 2. COMMENTS
-- ============================================

COMMENT ON COLUMN users.must_change_password IS 'When TRUE, user must change password before accessing the application';

-- ============================================
-- 3. INDEX (optional, for querying users who need password change)
-- ============================================

CREATE INDEX IF NOT EXISTS idx_users_must_change_password ON users(must_change_password) WHERE must_change_password = TRUE;
