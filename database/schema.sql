-- GPO Dashboard PostgreSQL Database Schema
-- Version: 1.0
-- Description: Complete database structure for Governance, Protection, Operation Security Posture Dashboard

-- ============================================
-- 1. EXTENSIONS
-- ============================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================
-- 2. ENUM TYPES
-- ============================================

-- User roles
CREATE TYPE user_role AS ENUM ('super_admin', 'admin', 'pic', 'viewer');

-- Request status for admin actions
CREATE TYPE request_status AS ENUM ('pending', 'approved', 'rejected', 'cancelled');

-- Evidence status
CREATE TYPE evidence_status AS ENUM ('pending', 'submitted', 'verified', 'rejected');

-- Asset status
CREATE TYPE asset_status AS ENUM ('done', 'in_progress', 'not_started', 'na');

-- ============================================
-- 3. CORE TABLES
-- ============================================

-- Users table
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    username VARCHAR(50) UNIQUE NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(100) NOT NULL,
    role user_role NOT NULL DEFAULT 'viewer',
    is_active BOOLEAN DEFAULT TRUE,
    last_login TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Create index on email and username for faster lookups
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_username ON users(username);

-- Categories (Governance, Protection, Operation)
CREATE TABLE categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    code VARCHAR(20) UNIQUE NOT NULL, -- 'governance', 'protection', 'operation'
    description TEXT,
    weight DECIMAL(5,4) NOT NULL CHECK (weight >= 0 AND weight <= 1),
    color VARCHAR(7), -- Hex color code
    icon VARCHAR(50),
    sort_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Items (Sub-categories under each category)
CREATE TABLE items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    category_id UUID REFERENCES categories(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    code VARCHAR(50) UNIQUE NOT NULL,
    description TEXT,
    weight DECIMAL(5,4) NOT NULL CHECK (weight >= 0 AND weight <= 1),
    sort_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    is_calculated BOOLEAN DEFAULT FALSE, -- TRUE for auto-calculated items like IT+TELCO+BSS Total
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_items_category ON items(category_id);

-- Objects (Individual metrics under each item)
CREATE TABLE objects (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    item_id UUID REFERENCES items(id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL,
    code VARCHAR(50) NOT NULL,
    description TEXT,
    weight DECIMAL(5,4) NOT NULL CHECK (weight >= 0 AND weight <= 1),
    target_score DECIMAL(6,2) DEFAULT 100.00,
    sort_order INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(item_id, code)
);

CREATE INDEX idx_objects_item ON objects(item_id);

-- PIC Assignments (which user is responsible for which item/object)
CREATE TABLE pic_assignments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    item_id UUID REFERENCES items(id) ON DELETE CASCADE,
    object_id UUID REFERENCES objects(id) ON DELETE SET NULL, -- NULL means responsible for entire item
    assigned_by UUID REFERENCES users(id),
    assigned_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    is_active BOOLEAN DEFAULT TRUE,
    UNIQUE(user_id, item_id, object_id)
);

CREATE INDEX idx_pic_user ON pic_assignments(user_id);
CREATE INDEX idx_pic_item ON pic_assignments(item_id);

-- ============================================
-- 4. SEGMENT/ASSET TABLES
-- ============================================

-- Segments (IT, BSS, Telco, etc.)
CREATE TABLE segments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    code VARCHAR(20) UNIQUE NOT NULL,
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Asset Categories (SQM Server, Database, Application, etc.)
CREATE TABLE asset_categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    code VARCHAR(50) UNIQUE NOT NULL,
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Assets (Individual servers, databases, applications)
CREATE TABLE assets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    segment_id UUID REFERENCES segments(id) ON DELETE CASCADE,
    category_id UUID REFERENCES asset_categories(id),
    hostname VARCHAR(255) NOT NULL,
    ip_address VARCHAR(45), -- Supports IPv6
    os VARCHAR(100),
    description TEXT,
    is_critical BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_assets_segment ON assets(segment_id);
CREATE INDEX idx_assets_category ON assets(category_id);

-- ============================================
-- 5. SCORING & TRACKING TABLES
-- ============================================

-- Quarters configuration
CREATE TABLE quarters (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    year INTEGER NOT NULL,
    quarter INTEGER NOT NULL CHECK (quarter >= 1 AND quarter <= 4),
    name VARCHAR(20) NOT NULL, -- 'Q1 2025'
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    target_score DECIMAL(5,2) DEFAULT 90.00,
    is_current BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(year, quarter)
);

-- Weekly tracking periods
CREATE TABLE weekly_periods (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    quarter_id UUID REFERENCES quarters(id) ON DELETE CASCADE,
    week_number INTEGER NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    collection_deadline TIMESTAMP WITH TIME ZONE, -- Friday 5PM
    is_locked BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(quarter_id, week_number)
);

CREATE INDEX idx_weekly_quarter ON weekly_periods(quarter_id);

-- Asset Security Requirements (linking assets to objects/security requirements)
CREATE TABLE asset_security_status (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    asset_id UUID REFERENCES assets(id) ON DELETE CASCADE,
    object_id UUID REFERENCES objects(id) ON DELETE CASCADE,
    weekly_period_id UUID REFERENCES weekly_periods(id) ON DELETE CASCADE,
    status asset_status NOT NULL DEFAULT 'not_started',
    coverage_percentage DECIMAL(5,2) DEFAULT 0.00,
    notes TEXT,
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(asset_id, object_id, weekly_period_id)
);

CREATE INDEX idx_asset_security_asset ON asset_security_status(asset_id);
CREATE INDEX idx_asset_security_object ON asset_security_status(object_id);
CREATE INDEX idx_asset_security_period ON asset_security_status(weekly_period_id);

-- Object Scores (calculated scores per object per week)
CREATE TABLE object_scores (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    object_id UUID REFERENCES objects(id) ON DELETE CASCADE,
    weekly_period_id UUID REFERENCES weekly_periods(id) ON DELETE CASCADE,
    total_assets INTEGER DEFAULT 0,
    completed_assets INTEGER DEFAULT 0,
    coverage_score DECIMAL(6,2) DEFAULT 0.00, -- (completed/total) * 100
    weighted_score DECIMAL(6,2) DEFAULT 0.00, -- coverage_score * weight
    calculated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    calculated_by UUID REFERENCES users(id),
    UNIQUE(object_id, weekly_period_id)
);

CREATE INDEX idx_object_scores_object ON object_scores(object_id);
CREATE INDEX idx_object_scores_period ON object_scores(weekly_period_id);

-- Item Scores (aggregated from object scores)
CREATE TABLE item_scores (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    item_id UUID REFERENCES items(id) ON DELETE CASCADE,
    weekly_period_id UUID REFERENCES weekly_periods(id) ON DELETE CASCADE,
    total_score DECIMAL(6,2) DEFAULT 0.00,
    weighted_score DECIMAL(6,2) DEFAULT 0.00,
    calculated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(item_id, weekly_period_id)
);

CREATE INDEX idx_item_scores_item ON item_scores(item_id);
CREATE INDEX idx_item_scores_period ON item_scores(weekly_period_id);

-- Category Scores (aggregated from item scores)
CREATE TABLE category_scores (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    category_id UUID REFERENCES categories(id) ON DELETE CASCADE,
    weekly_period_id UUID REFERENCES weekly_periods(id) ON DELETE CASCADE,
    total_score DECIMAL(6,2) DEFAULT 0.00,
    weighted_score DECIMAL(6,2) DEFAULT 0.00,
    target_score DECIMAL(6,2) DEFAULT 100.00,
    status VARCHAR(20), -- 'on_track', 'at_risk', 'critical'
    calculated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(category_id, weekly_period_id)
);

CREATE INDEX idx_category_scores_category ON category_scores(category_id);
CREATE INDEX idx_category_scores_period ON category_scores(weekly_period_id);

-- Overall GPO Scores
CREATE TABLE overall_scores (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    weekly_period_id UUID REFERENCES weekly_periods(id) ON DELETE CASCADE,
    governance_score DECIMAL(6,2) DEFAULT 0.00,
    protection_score DECIMAL(6,2) DEFAULT 0.00,
    operation_score DECIMAL(6,2) DEFAULT 0.00,
    total_score DECIMAL(6,2) DEFAULT 0.00,
    target_score DECIMAL(6,2) DEFAULT 100.00,
    status VARCHAR(20),
    calculated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(weekly_period_id)
);

-- ============================================
-- 6. EVIDENCE & AUDIT TABLES
-- ============================================

-- Evidence uploads
CREATE TABLE evidence (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    asset_security_id UUID REFERENCES asset_security_status(id) ON DELETE CASCADE,
    file_name VARCHAR(255) NOT NULL,
    file_path VARCHAR(500) NOT NULL,
    file_type VARCHAR(50),
    file_size INTEGER,
    description TEXT,
    status evidence_status DEFAULT 'pending',
    uploaded_by UUID REFERENCES users(id),
    uploaded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    verified_by UUID REFERENCES users(id),
    verified_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_evidence_asset_security ON evidence(asset_security_id);
CREATE INDEX idx_evidence_status ON evidence(status);

-- Audit log
CREATE TABLE audit_log (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id),
    action VARCHAR(50) NOT NULL, -- 'create', 'update', 'delete', 'login', 'logout'
    entity_type VARCHAR(50) NOT NULL, -- 'asset', 'score', 'user', etc.
    entity_id UUID,
    old_values JSONB,
    new_values JSONB,
    ip_address VARCHAR(45),
    user_agent TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_audit_user ON audit_log(user_id);
CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX idx_audit_created ON audit_log(created_at);

-- ============================================
-- 7. ADMIN REQUEST TABLES
-- ============================================

-- Admin requests (for adding new areas, changing weights, etc.)
CREATE TABLE admin_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    requested_by UUID REFERENCES users(id),
    request_type VARCHAR(50) NOT NULL, -- 'add_item', 'add_object', 'change_weight', 'change_target'
    entity_type VARCHAR(50), -- 'category', 'item', 'object'
    entity_id UUID,
    request_data JSONB NOT NULL, -- Contains the requested changes
    reason TEXT,
    status request_status DEFAULT 'pending',
    reviewed_by UUID REFERENCES users(id),
    reviewed_at TIMESTAMP WITH TIME ZONE,
    review_notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_admin_requests_status ON admin_requests(status);
CREATE INDEX idx_admin_requests_requester ON admin_requests(requested_by);

-- ============================================
-- 8. SESSION MANAGEMENT
-- ============================================

-- Refresh tokens (for JWT refresh token rotation)
CREATE TABLE refresh_tokens (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL UNIQUE, -- SHA-256 hash of token
    fingerprint VARCHAR(32), -- Device fingerprint for additional security
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    ip_address VARCHAR(45),
    user_agent TEXT,
    is_revoked BOOLEAN DEFAULT FALSE,
    revoked_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_refresh_tokens_user ON refresh_tokens(user_id);
CREATE INDEX idx_refresh_tokens_hash ON refresh_tokens(token_hash);
CREATE INDEX idx_refresh_tokens_expires ON refresh_tokens(expires_at);
CREATE INDEX idx_refresh_tokens_active ON refresh_tokens(user_id, is_revoked) WHERE is_revoked = FALSE;

-- ============================================
-- 9. VIEWS FOR REPORTING
-- ============================================

-- View: Current week scores by object
CREATE OR REPLACE VIEW v_current_object_scores AS
SELECT 
    o.id AS object_id,
    o.name AS object_name,
    o.code AS object_code,
    i.id AS item_id,
    i.name AS item_name,
    c.id AS category_id,
    c.name AS category_name,
    os.total_assets,
    os.completed_assets,
    os.coverage_score,
    os.weighted_score,
    wp.week_number,
    wp.start_date,
    wp.end_date
FROM objects o
JOIN items i ON o.item_id = i.id
JOIN categories c ON i.category_id = c.id
LEFT JOIN object_scores os ON o.id = os.object_id
LEFT JOIN weekly_periods wp ON os.weekly_period_id = wp.id
WHERE wp.is_locked = FALSE OR wp.id IS NULL;

-- View: PIC responsibilities
CREATE OR REPLACE VIEW v_pic_responsibilities AS
SELECT 
    u.id AS user_id,
    u.full_name,
    u.email,
    pa.item_id,
    i.name AS item_name,
    pa.object_id,
    o.name AS object_name,
    c.name AS category_name
FROM pic_assignments pa
JOIN users u ON pa.user_id = u.id
JOIN items i ON pa.item_id = i.id
LEFT JOIN objects o ON pa.object_id = o.id
JOIN categories c ON i.category_id = c.id
WHERE pa.is_active = TRUE AND u.is_active = TRUE;

-- View: Dashboard summary
CREATE OR REPLACE VIEW v_dashboard_summary AS
SELECT 
    q.name AS quarter_name,
    q.target_score AS quarter_target,
    os.governance_score,
    os.protection_score,
    os.operation_score,
    os.total_score,
    os.status,
    wp.week_number,
    wp.end_date AS week_ending
FROM overall_scores os
JOIN weekly_periods wp ON os.weekly_period_id = wp.id
JOIN quarters q ON wp.quarter_id = q.id
ORDER BY q.year DESC, q.quarter DESC, wp.week_number DESC;

-- ============================================
-- 10. FUNCTIONS & TRIGGERS
-- ============================================

-- Function to update timestamp
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply updated_at trigger to relevant tables
CREATE TRIGGER tr_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER tr_categories_updated_at BEFORE UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER tr_items_updated_at BEFORE UPDATE ON items FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER tr_objects_updated_at BEFORE UPDATE ON objects FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER tr_assets_updated_at BEFORE UPDATE ON assets FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Function to calculate object score
CREATE OR REPLACE FUNCTION calculate_object_score(
    p_object_id UUID,
    p_weekly_period_id UUID
) RETURNS DECIMAL AS $$
DECLARE
    v_total_assets INTEGER;
    v_completed_assets INTEGER;
    v_object_weight DECIMAL;
    v_coverage_score DECIMAL;
BEGIN
    -- Get object weight
    SELECT weight INTO v_object_weight FROM objects WHERE id = p_object_id;
    
    -- Count total and completed assets
    SELECT 
        COUNT(*),
        COUNT(*) FILTER (WHERE status = 'done')
    INTO v_total_assets, v_completed_assets
    FROM asset_security_status
    WHERE object_id = p_object_id AND weekly_period_id = p_weekly_period_id;
    
    -- Calculate coverage score
    IF v_total_assets > 0 THEN
        v_coverage_score := (v_completed_assets::DECIMAL / v_total_assets) * 100;
    ELSE
        v_coverage_score := 0;
    END IF;
    
    -- Insert or update object score
    INSERT INTO object_scores (object_id, weekly_period_id, total_assets, completed_assets, coverage_score, weighted_score, calculated_at)
    VALUES (p_object_id, p_weekly_period_id, v_total_assets, v_completed_assets, v_coverage_score, v_coverage_score * v_object_weight, CURRENT_TIMESTAMP)
    ON CONFLICT (object_id, weekly_period_id) 
    DO UPDATE SET 
        total_assets = EXCLUDED.total_assets,
        completed_assets = EXCLUDED.completed_assets,
        coverage_score = EXCLUDED.coverage_score,
        weighted_score = EXCLUDED.weighted_score,
        calculated_at = CURRENT_TIMESTAMP;
    
    RETURN v_coverage_score;
END;
$$ LANGUAGE plpgsql;

-- Function to recalculate all scores for a weekly period
CREATE OR REPLACE FUNCTION recalculate_weekly_scores(p_weekly_period_id UUID)
RETURNS void AS $$
DECLARE
    v_object RECORD;
    v_item RECORD;
    v_category RECORD;
    v_item_score DECIMAL;
    v_category_score DECIMAL;
    v_governance_score DECIMAL := 0;
    v_protection_score DECIMAL := 0;
    v_operation_score DECIMAL := 0;
    v_total_score DECIMAL;
BEGIN
    -- Calculate all object scores
    FOR v_object IN SELECT id FROM objects WHERE is_active = TRUE LOOP
        PERFORM calculate_object_score(v_object.id, p_weekly_period_id);
    END LOOP;
    
    -- Calculate item scores
    FOR v_item IN SELECT id, weight FROM items WHERE is_active = TRUE LOOP
        SELECT COALESCE(SUM(coverage_score * o.weight), 0)
        INTO v_item_score
        FROM object_scores os
        JOIN objects o ON os.object_id = o.id
        WHERE o.item_id = v_item.id AND os.weekly_period_id = p_weekly_period_id;
        
        INSERT INTO item_scores (item_id, weekly_period_id, total_score, weighted_score, calculated_at)
        VALUES (v_item.id, p_weekly_period_id, v_item_score, v_item_score * v_item.weight, CURRENT_TIMESTAMP)
        ON CONFLICT (item_id, weekly_period_id) 
        DO UPDATE SET total_score = EXCLUDED.total_score, weighted_score = EXCLUDED.weighted_score, calculated_at = CURRENT_TIMESTAMP;
    END LOOP;
    
    -- Calculate category scores
    FOR v_category IN SELECT id, code, weight FROM categories WHERE is_active = TRUE LOOP
        SELECT COALESCE(SUM(total_score * i.weight), 0)
        INTO v_category_score
        FROM item_scores iss
        JOIN items i ON iss.item_id = i.id
        WHERE i.category_id = v_category.id AND iss.weekly_period_id = p_weekly_period_id;
        
        INSERT INTO category_scores (category_id, weekly_period_id, total_score, weighted_score, calculated_at)
        VALUES (v_category.id, p_weekly_period_id, v_category_score, v_category_score * v_category.weight, CURRENT_TIMESTAMP)
        ON CONFLICT (category_id, weekly_period_id) 
        DO UPDATE SET total_score = EXCLUDED.total_score, weighted_score = EXCLUDED.weighted_score, calculated_at = CURRENT_TIMESTAMP;
        
        -- Store by category code
        IF v_category.code = 'governance' THEN
            v_governance_score := v_category_score;
        ELSIF v_category.code = 'protection' THEN
            v_protection_score := v_category_score;
        ELSIF v_category.code = 'operation' THEN
            v_operation_score := v_category_score;
        END IF;
    END LOOP;
    
    -- Calculate overall score (weighted)
    v_total_score := (v_governance_score * 0.15) + (v_protection_score * 0.55) + (v_operation_score * 0.30);
    
    -- Insert overall score
    INSERT INTO overall_scores (weekly_period_id, governance_score, protection_score, operation_score, total_score, calculated_at)
    VALUES (p_weekly_period_id, v_governance_score, v_protection_score, v_operation_score, v_total_score, CURRENT_TIMESTAMP)
    ON CONFLICT (weekly_period_id) 
    DO UPDATE SET 
        governance_score = EXCLUDED.governance_score,
        protection_score = EXCLUDED.protection_score,
        operation_score = EXCLUDED.operation_score,
        total_score = EXCLUDED.total_score,
        calculated_at = CURRENT_TIMESTAMP;
END;
$$ LANGUAGE plpgsql;

-- ============================================
-- 11. INITIAL SEED DATA
-- ============================================

-- Insert default categories
INSERT INTO categories (name, code, description, weight, color, icon, sort_order) VALUES
('Governance', 'governance', 'Policies, procedures, and compliance frameworks', 0.15, '#10B981', '📋', 1),
('Protection', 'protection', 'Security controls and protective measures', 0.55, '#3B82F6', '🛡️', 2),
('Operation', 'operation', 'Operational security and incident response', 0.30, '#F59E0B', '⚙️', 3);

-- Insert segments
INSERT INTO segments (name, code) VALUES
('IT', 'it'),
('BSS', 'bss'),
('Telco', 'telco');

-- Insert asset categories
INSERT INTO asset_categories (name, code) VALUES
('SQM Server', 'sqm_server'),
('Database', 'database'),
('Application', 'application'),
('Network Device', 'network_device'),
('Endpoint', 'endpoint');

-- Insert default super admin user (password: admin123 - CHANGE IN PRODUCTION!)
INSERT INTO users (username, email, password_hash, full_name, role) VALUES
('superadmin', 'superadmin@company.com', crypt('admin123', gen_salt('bf')), 'Super Administrator', 'super_admin');

-- ============================================
-- 12. ROW LEVEL SECURITY (RLS)
-- ============================================

-- Enable RLS on sensitive tables
ALTER TABLE asset_security_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence ENABLE ROW LEVEL SECURITY;

-- Policy: PICs can only update their assigned areas
CREATE POLICY pic_asset_security_policy ON asset_security_status
    FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM pic_assignments pa
            WHERE pa.user_id = current_setting('app.current_user_id')::UUID
            AND (pa.object_id = asset_security_status.object_id OR pa.item_id = (SELECT item_id FROM objects WHERE id = asset_security_status.object_id))
            AND pa.is_active = TRUE
        )
        OR EXISTS (
            SELECT 1 FROM users u
            WHERE u.id = current_setting('app.current_user_id')::UUID
            AND u.role IN ('admin', 'super_admin')
        )
    );

-- ============================================
-- 13. COMMENTS
-- ============================================

COMMENT ON TABLE users IS 'User accounts with role-based access control';
COMMENT ON TABLE categories IS 'Main GPO categories: Governance, Protection, Operation';
COMMENT ON TABLE items IS 'Sub-categories under each main category';
COMMENT ON TABLE objects IS 'Individual security metrics/controls';
COMMENT ON TABLE assets IS 'IT assets (servers, databases, applications)';
COMMENT ON TABLE asset_security_status IS 'Weekly security status tracking per asset per security requirement';
COMMENT ON TABLE evidence IS 'Evidence files uploaded by PICs';
COMMENT ON TABLE admin_requests IS 'Requests from admins that require super admin approval';
COMMENT ON FUNCTION calculate_object_score IS 'Calculates coverage score for a specific object in a weekly period';
COMMENT ON FUNCTION recalculate_weekly_scores IS 'Recalculates all scores (object, item, category, overall) for a weekly period';
