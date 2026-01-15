-- Migration: Add MFA columns and login_history table
-- Version: 1.1
-- Description: Adds MFA support and login history tracking

-- ============================================
-- 1. ADD MFA COLUMNS TO USERS TABLE
-- ============================================

-- MFA enabled flag
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_enabled BOOLEAN DEFAULT FALSE;

-- MFA secret for TOTP
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secret VARCHAR(64);

-- When MFA was verified/enabled
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_verified_at TIMESTAMP WITH TIME ZONE;

-- Backup codes for MFA recovery
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_backup_codes TEXT[];

-- ============================================
-- 2. CREATE LOGIN HISTORY TABLE
-- ============================================

CREATE TABLE IF NOT EXISTS login_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    ip_address VARCHAR(45),
    user_agent TEXT,
    status VARCHAR(20) NOT NULL, -- 'success', 'failed', 'mfa_required', 'mfa_failed'
    failure_reason VARCHAR(255),
    login_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Create indexes for login_history
CREATE INDEX IF NOT EXISTS idx_login_history_user ON login_history(user_id);
CREATE INDEX IF NOT EXISTS idx_login_history_login_at ON login_history(login_at);
CREATE INDEX IF NOT EXISTS idx_login_history_status ON login_history(status);

-- ============================================
-- 3. COMMENTS
-- ============================================

COMMENT ON COLUMN users.mfa_enabled IS 'Whether MFA (TOTP) is enabled for the user';
COMMENT ON COLUMN users.mfa_secret IS 'TOTP secret key for authenticator apps';
COMMENT ON COLUMN users.mfa_verified_at IS 'When MFA was successfully set up and verified';
COMMENT ON COLUMN users.mfa_backup_codes IS 'One-time backup codes for MFA recovery';
COMMENT ON TABLE login_history IS 'Tracks all login attempts for security auditing';
