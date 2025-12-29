-- GPO Dashboard Seed Data
-- Complete Structure with All Categories, Items, and Objects
-- Version 2.0

-- ============================================
-- 1. CATEGORIES (Main Pillars)
-- ============================================
-- Note: Categories are created in schema.sql
-- Governance: 15%, Protection: 55%, Operation: 30%

-- ============================================
-- 2. ITEMS & OBJECTS (Sub-Categories)
-- ============================================

DO $$
DECLARE
    v_governance_id UUID;
    v_protection_id UUID;
    v_operation_id UUID;
    v_item_id UUID;
BEGIN
    -- Get category IDs
    SELECT id INTO v_governance_id FROM categories WHERE code = 'governance';
    SELECT id INTO v_protection_id FROM categories WHERE code = 'protection';
    SELECT id INTO v_operation_id FROM categories WHERE code = 'operation';

    -- ══════════════════════════════════════════════════════════════
    -- GOVERNANCE (15% of Overall Score)
    -- ══════════════════════════════════════════════════════════════
    
    -- 1. Policy and Procedure Review (50% of Governance)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_governance_id, 'Policy and Procedure Review', 'policy_procedure', 0.50, 
            'Review and compliance of security policies and procedures', 1)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Policy and Procedure Review', 'policy_review', 1.00, 85.00, 
     'Percentage of policies reviewed and updated', 1);

    -- 2. Cyber Security Framework (50% of Governance)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_governance_id, 'Cyber Security Framework (ISO27001 & NIST)', 'cyber_framework', 0.50,
            'Compliance with ISO27001 and NIST frameworks', 2)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'ISO27001 & NIST Compliance', 'framework_compliance', 1.00, 97.00,
     'Framework compliance score', 1);

    -- ══════════════════════════════════════════════════════════════
    -- PROTECTION (55% of Overall Score)
    -- ══════════════════════════════════════════════════════════════
    
    -- 1. Server Assets IT (13.75% of Protection)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_protection_id, 'Server Assets IT', 'server_assets_it', 0.1375,
            'IT server security coverage and compliance', 1)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Host Protection (HIPS & EDR)', 'it_hips_edr', 0.20, 91.00, 
     'HIPS and EDR agent deployment on IT servers', 1),
    (v_item_id, 'MBSS / Hardening compliance per CMDB in Jan', 'it_mbss_hardening', 0.20, 90.00,
     'Server hardening compliance based on CMDB baseline', 2),
    (v_item_id, 'Internal VA Scan', 'it_va_scan', 0.00, 100.00,
     'Internal vulnerability assessment scan coverage', 3),
    (v_item_id, 'VA Remaining (No Critical & High)', 'it_va_remaining', 0.20, 80.00,
     'Remediation status - no critical/high vulnerabilities remaining', 4),
    (v_item_id, 'Syslog Onboard', 'it_syslog', 0.20, 90.00,
     'Servers onboarded to centralized logging (SIEM)', 5),
    (v_item_id, 'CyberArk Coverage', 'it_cyberark', 0.20, 95.00,
     'Privileged access management coverage', 6);

    -- 2. Server Assets Telco (13.75% of Protection)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_protection_id, 'Server Assets Telco', 'server_assets_telco', 0.1375,
            'Telco server security coverage and compliance', 2)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Host Protection (HIPS & EDR)', 'telco_hips_edr', 0.20, 90.00,
     'HIPS and EDR agent deployment on Telco servers', 1),
    (v_item_id, 'MBSS / Hardening compliance per CMDB in Jan', 'telco_mbss_hardening', 0.20, 95.00,
     'Server hardening compliance based on CMDB baseline', 2),
    (v_item_id, 'Internal VA Scan', 'telco_va_scan', 0.00, 100.00,
     'Internal vulnerability assessment scan coverage', 3),
    (v_item_id, 'VA Remaining (No Critical & High)', 'telco_va_remaining', 0.20, 88.00,
     'Remediation status - no critical/high vulnerabilities remaining', 4),
    (v_item_id, 'Syslog Onboard', 'telco_syslog', 0.20, 97.00,
     'Servers onboarded to centralized logging (SIEM)', 5),
    (v_item_id, 'CyberArk Coverage', 'telco_cyberark', 0.20, 98.00,
     'Privileged access management coverage', 6);

    -- 3. Server Assets BSS (13.75% of Protection)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_protection_id, 'Server Assets BSS', 'server_assets_bss', 0.1375,
            'BSS server security coverage and compliance', 3)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Host Protection (HIPS & EDR)', 'bss_hips_edr', 0.20, 85.00,
     'HIPS and EDR agent deployment on BSS servers', 1),
    (v_item_id, 'MBSS / Hardening compliance per CMDB in Jan', 'bss_mbss_hardening', 0.20, 80.00,
     'Server hardening compliance based on CMDB baseline', 2),
    (v_item_id, 'Internal VA Scan', 'bss_va_scan', 0.00, 100.00,
     'Internal vulnerability assessment scan coverage', 3),
    (v_item_id, 'VA Remaining (No Critical & High)', 'bss_va_remaining', 0.20, 70.00,
     'Remediation status - no critical/high vulnerabilities remaining', 4),
    (v_item_id, 'Syslog Onboard', 'bss_syslog', 0.20, 85.00,
     'Servers onboarded to centralized logging (SIEM)', 5),
    (v_item_id, 'CyberArk Coverage', 'bss_cyberark', 0.20, 80.00,
     'Privileged access management coverage', 6);

    -- 4. Server Assets Total (IT+TELCO+BSS Average) - CALCULATED ITEM
    -- Weight = 0 because it's derived from IT, Telco, BSS scores (not double-counted)
    INSERT INTO items (category_id, name, code, weight, description, sort_order, is_calculated)
    VALUES (v_protection_id, 'Total Server Assets (IT+TELCO+BSS)', 'server_assets_total', 0.00,
            'Average score of IT, Telco, and BSS server assets - Auto-calculated', 4, TRUE)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Combined Server Assets Score', 'server_total_score', 1.00, 90.00,
     'Average of IT + Telco + BSS scores (auto-calculated)', 1);

    -- 5. Host Security EUC (13.75% of Protection)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_protection_id, 'Host Security EUC', 'host_security_euc', 0.1375,
            'End User Computing (workstations/laptops) security', 5)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'EDR Status', 'euc_edr_status', 0.40, 100.00,
     'EDR agent deployment on all endpoints', 1),
    (v_item_id, 'MBSS / Hardening', 'euc_mbss_hardening', 0.20, 95.00,
     'Endpoint hardening compliance', 2),
    (v_item_id, 'Patch Status', 'euc_patch_status', 0.20, 90.00,
     'OS and application patch compliance', 3),
    (v_item_id, 'DLP', 'euc_dlp', 0.20, 90.00,
     'Data Loss Prevention agent coverage', 4);

    -- 6. Network Security Protection (15% of Protection)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_protection_id, 'Network Security Protection', 'network_security', 0.15,
            'Network perimeter and internal security controls', 6)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Firewall Internal', 'net_firewall_internal', 0.15, 100.00,
     'Internal firewall coverage and rule compliance', 1),
    (v_item_id, 'Firewall External', 'net_firewall_external', 0.15, 100.00,
     'External/perimeter firewall coverage', 2),
    (v_item_id, 'IPS/IDS', 'net_ips_ids', 0.20, 95.00,
     'Intrusion Prevention/Detection System coverage', 3),
    (v_item_id, 'NAC', 'net_nac', 0.15, 85.00,
     'Network Access Control implementation', 4),
    (v_item_id, 'Anti DDOS - Cloud', 'net_ddos_cloud', 0.15, 100.00,
     'Cloud-based DDoS protection', 5),
    (v_item_id, 'Anti DDOS - On prem', 'net_ddos_onprem', 0.20, 90.00,
     'On-premise DDoS protection', 6);

    -- 7. Application Security (15% of Protection)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_protection_id, 'Application Security', 'app_security', 0.15,
            'Application vulnerability management and security testing', 7)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Penetration Testing (RAV)', 'app_pentest', 0.20, 97.00,
     'Regular application penetration testing', 1),
    (v_item_id, 'Public VA Governance', 'app_va_governance', 0.20, 100.00,
     'Public-facing application vulnerability governance', 2),
    (v_item_id, 'Public App Partner', 'app_partner', 0.15, 95.00,
     'Partner application security assessment', 3),
    (v_item_id, 'Non-Public Internal App - VAPT', 'app_internal_vapt', 0.25, 100.00,
     'Internal application security testing', 4),
    (v_item_id, 'WAF/API Rule', 'app_waf_api', 0.10, 100.00,
     'Web Application Firewall and API security', 5),
    (v_item_id, 'UAM Implementation', 'app_uam', 0.10, 85.00,
     'User Activity Monitoring implementation', 6);

    -- 8. Cloud Protection (15% of Protection)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_protection_id, 'Cloud Protection', 'cloud_protection', 0.15,
            'Cloud infrastructure and workload security', 8)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Cloud Security Visibility', 'cloud_visibility', 0.25, 97.00,
     'Cloud security posture visibility and monitoring', 1),
    (v_item_id, 'Cloud Workload Protection', 'cloud_workload', 0.25, 90.00,
     'Cloud workload protection platform coverage', 2),
    (v_item_id, 'Cloud Application Security', 'cloud_app_security', 0.25, 95.00,
     'Cloud-native application security', 3),
    (v_item_id, 'Cloud Data Security', 'cloud_data_security', 0.25, 92.00,
     'Cloud data encryption and protection', 4);

    -- ══════════════════════════════════════════════════════════════
    -- OPERATION (30% of Overall Score)
    -- ══════════════════════════════════════════════════════════════
    
    -- 1. MTTR (20% of Operation)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_operation_id, 'MTTR', 'mttr', 0.20,
            'Mean Time To Remediate security incidents', 1)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Security Incident MTTR', 'mttr_score', 1.00, 100.00,
     'Average time to remediate security incidents vs SLA', 1);

    -- 2. Bug Bounty Open Issue (15% of Operation)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_operation_id, 'Bug Bounty Open Issue', 'bug_bounty', 0.15,
            'Bug bounty program issue remediation', 2)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Bug Bounty Remediation', 'bug_bounty_score', 1.00, 100.00,
     'Percentage of bug bounty issues remediated within SLA', 1);

    -- 3. Threat Intelligence (15% of Operation)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_operation_id, 'Threat Intelligence', 'threat_intel', 0.15,
            'Threat intelligence response and remediation', 3)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Threat Intel Response', 'threat_intel_score', 1.00, 100.00,
     'Response rate to threat intelligence alerts', 1);

    -- 4. Human Firewall Effectiveness (15% of Operation)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_operation_id, 'Human Firewall Effectiveness', 'human_firewall_eff', 0.15,
            'Employee security awareness effectiveness', 4)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Phishing Test Pass Rate', 'hf_effectiveness_score', 1.00, 95.00,
     'Percentage of employees who correctly identify phishing', 1);

    -- 5. Red Teaming (10% of Operation)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_operation_id, 'Red Teaming', 'red_teaming', 0.10,
            'Red team exercise results and improvements', 5)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Red Team Exercise Score', 'red_team_score', 1.00, 80.00,
     'Score from latest red team exercise', 1);

    -- 6. Human Firewall Readiness (15% of Operation)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_operation_id, 'Human Firewall Readiness', 'human_firewall_read', 0.15,
            'Security awareness training completion', 6)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Security Awareness Completion', 'hf_readiness_score', 1.00, 90.00,
     'Percentage of employees completed security training', 1);

    -- 7. Phishing Exercise (10% of Operation)
    INSERT INTO items (category_id, name, code, weight, description, sort_order)
    VALUES (v_operation_id, 'Phishing Exercise', 'phishing_exercise', 0.10,
            'Phishing simulation exercise results', 7)
    RETURNING id INTO v_item_id;
    
    INSERT INTO objects (item_id, name, code, weight, target_score, description, sort_order) VALUES
    (v_item_id, 'Phishing Exercise Score', 'phishing_exercise_score', 1.00, 85.00,
     'Score from phishing simulation exercises', 1);

END $$;

-- ============================================
-- 3. QUARTERS & WEEKLY PERIODS
-- ============================================

-- Insert 2025 quarters with target scores
INSERT INTO quarters (year, quarter, name, start_date, end_date, target_score, is_current) VALUES
(2025, 1, 'Q1 2025', '2025-01-01', '2025-03-31', 90.00, FALSE),
(2025, 2, 'Q2 2025', '2025-04-01', '2025-06-30', 92.00, FALSE),
(2025, 3, 'Q3 2025', '2025-07-01', '2025-09-30', 94.00, FALSE),
(2025, 4, 'Q4 2025', '2025-10-01', '2025-12-31', 97.00, TRUE);

-- Insert weekly periods for Q4 2025 (13 weeks)
DO $$
DECLARE
    v_quarter_id UUID;
    v_week_num INTEGER;
    v_start_date DATE;
    v_end_date DATE;
BEGIN
    SELECT id INTO v_quarter_id FROM quarters WHERE year = 2025 AND quarter = 4;
    
    v_start_date := '2025-10-06'; -- First Monday of Q4
    
    FOR v_week_num IN 1..13 LOOP
        v_end_date := v_start_date + INTERVAL '4 days'; -- Friday
        
        INSERT INTO weekly_periods (quarter_id, week_number, start_date, end_date, collection_deadline, is_locked)
        VALUES (
            v_quarter_id, 
            v_week_num, 
            v_start_date, 
            v_end_date,
            (v_end_date + TIME '17:00:00')::TIMESTAMP WITH TIME ZONE,
            FALSE
        );
        
        v_start_date := v_start_date + INTERVAL '7 days';
    END LOOP;
END $$;

-- ============================================
-- 4. SEGMENTS (Asset Groupings)
-- ============================================
-- Segments are created in schema.sql: IT, BSS, Telco, EUC

-- ============================================
-- 5. SAMPLE ASSETS FOR EACH SEGMENT
-- ============================================

DO $$
DECLARE
    v_it_segment_id UUID;
    v_bss_segment_id UUID;
    v_telco_segment_id UUID;
    v_euc_segment_id UUID;
    v_server_category_id UUID;
    v_db_category_id UUID;
    v_app_category_id UUID;
    v_workstation_category_id UUID;
BEGIN
    -- Get segment IDs
    SELECT id INTO v_it_segment_id FROM segments WHERE code = 'it';
    SELECT id INTO v_bss_segment_id FROM segments WHERE code = 'bss';
    SELECT id INTO v_telco_segment_id FROM segments WHERE code = 'telco';
    SELECT id INTO v_euc_segment_id FROM segments WHERE code = 'euc';
    
    -- Get category IDs
    SELECT id INTO v_server_category_id FROM asset_categories WHERE code = 'server';
    SELECT id INTO v_db_category_id FROM asset_categories WHERE code = 'database';
    SELECT id INTO v_app_category_id FROM asset_categories WHERE code = 'application';
    SELECT id INTO v_workstation_category_id FROM asset_categories WHERE code = 'workstation';

    -- ========== IT SEGMENT ASSETS ==========
    INSERT INTO assets (segment_id, category_id, hostname, ip_address, os, is_critical, description) VALUES
    (v_it_segment_id, v_server_category_id, 'IT-WEB-001', '10.1.1.10', 'RHEL 8.6', TRUE, 'Web Server - Production'),
    (v_it_segment_id, v_server_category_id, 'IT-WEB-002', '10.1.1.11', 'RHEL 8.6', TRUE, 'Web Server - Production'),
    (v_it_segment_id, v_server_category_id, 'IT-APP-001', '10.1.2.10', 'RHEL 8.6', TRUE, 'Application Server'),
    (v_it_segment_id, v_server_category_id, 'IT-APP-002', '10.1.2.11', 'RHEL 8.6', TRUE, 'Application Server'),
    (v_it_segment_id, v_db_category_id, 'IT-DB-001', '10.1.3.10', 'Oracle Linux 8', TRUE, 'Oracle Database Primary'),
    (v_it_segment_id, v_db_category_id, 'IT-DB-002', '10.1.3.11', 'Oracle Linux 8', TRUE, 'Oracle Database Standby'),
    (v_it_segment_id, v_server_category_id, 'IT-FILE-001', '10.1.4.10', 'Windows Server 2019', FALSE, 'File Server'),
    (v_it_segment_id, v_server_category_id, 'IT-AD-001', '10.1.5.10', 'Windows Server 2019', TRUE, 'Active Directory DC'),
    (v_it_segment_id, v_server_category_id, 'IT-AD-002', '10.1.5.11', 'Windows Server 2019', TRUE, 'Active Directory DC'),
    (v_it_segment_id, v_server_category_id, 'IT-MAIL-001', '10.1.6.10', 'Windows Server 2019', TRUE, 'Mail Server');

    -- ========== BSS SEGMENT ASSETS ==========
    INSERT INTO assets (segment_id, category_id, hostname, ip_address, os, is_critical, description) VALUES
    (v_bss_segment_id, v_server_category_id, 'BSS-CRM-001', '10.2.1.10', 'RHEL 8.6', TRUE, 'CRM Application Server'),
    (v_bss_segment_id, v_server_category_id, 'BSS-CRM-002', '10.2.1.11', 'RHEL 8.6', TRUE, 'CRM Application Server'),
    (v_bss_segment_id, v_server_category_id, 'BSS-BILL-001', '10.2.2.10', 'RHEL 8.6', TRUE, 'Billing System'),
    (v_bss_segment_id, v_server_category_id, 'BSS-BILL-002', '10.2.2.11', 'RHEL 8.6', TRUE, 'Billing System'),
    (v_bss_segment_id, v_db_category_id, 'BSS-DB-001', '10.2.3.10', 'Oracle Linux 8', TRUE, 'BSS Database Primary'),
    (v_bss_segment_id, v_db_category_id, 'BSS-DB-002', '10.2.3.11', 'Oracle Linux 8', TRUE, 'BSS Database Standby'),
    (v_bss_segment_id, v_server_category_id, 'BSS-API-001', '10.2.4.10', 'RHEL 8.6', TRUE, 'API Gateway'),
    (v_bss_segment_id, v_server_category_id, 'BSS-API-002', '10.2.4.11', 'RHEL 8.6', TRUE, 'API Gateway');

    -- ========== TELCO SEGMENT ASSETS ==========
    INSERT INTO assets (segment_id, category_id, hostname, ip_address, os, is_critical, description) VALUES
    (v_telco_segment_id, v_server_category_id, 'TELCO-SQM-001', '10.3.1.10', 'RHEL 8.6', TRUE, 'SQM Server'),
    (v_telco_segment_id, v_server_category_id, 'TELCO-SQM-002', '10.3.1.11', 'RHEL 8.6', TRUE, 'SQM Server'),
    (v_telco_segment_id, v_server_category_id, 'TELCO-SQM-003', '10.3.1.12', 'RHEL 8.6', TRUE, 'SQM Server'),
    (v_telco_segment_id, v_server_category_id, 'TELCO-OSS-001', '10.3.2.10', 'RHEL 8.6', TRUE, 'OSS Platform'),
    (v_telco_segment_id, v_server_category_id, 'TELCO-OSS-002', '10.3.2.11', 'RHEL 8.6', TRUE, 'OSS Platform'),
    (v_telco_segment_id, v_db_category_id, 'TELCO-DB-001', '10.3.3.10', 'Oracle Linux 8', TRUE, 'Telco Database Primary'),
    (v_telco_segment_id, v_db_category_id, 'TELCO-DB-002', '10.3.3.11', 'Oracle Linux 8', TRUE, 'Telco Database Standby'),
    (v_telco_segment_id, v_server_category_id, 'TELCO-NMS-001', '10.3.4.10', 'RHEL 8.6', TRUE, 'Network Management'),
    (v_telco_segment_id, v_server_category_id, 'TELCO-NMS-002', '10.3.4.11', 'RHEL 8.6', FALSE, 'Network Management DR'),
    (v_telco_segment_id, v_server_category_id, 'TELCO-PROV-001', '10.3.5.10', 'RHEL 8.6', TRUE, 'Provisioning Server');

    -- ========== EUC SEGMENT ASSETS (Sample Workstations) ==========
    INSERT INTO assets (segment_id, category_id, hostname, ip_address, os, is_critical, description) VALUES
    (v_euc_segment_id, v_workstation_category_id, 'WS-IT-001', '192.168.1.100', 'Windows 11', FALSE, 'IT Department Workstation'),
    (v_euc_segment_id, v_workstation_category_id, 'WS-IT-002', '192.168.1.101', 'Windows 11', FALSE, 'IT Department Workstation'),
    (v_euc_segment_id, v_workstation_category_id, 'WS-FIN-001', '192.168.2.100', 'Windows 11', TRUE, 'Finance Department'),
    (v_euc_segment_id, v_workstation_category_id, 'WS-FIN-002', '192.168.2.101', 'Windows 11', TRUE, 'Finance Department'),
    (v_euc_segment_id, v_workstation_category_id, 'WS-HR-001', '192.168.3.100', 'Windows 11', FALSE, 'HR Department'),
    (v_euc_segment_id, v_workstation_category_id, 'WS-EXEC-001', '192.168.4.100', 'MacOS Ventura', TRUE, 'Executive Laptop');

END $$;

-- ============================================
-- 6. FUNCTION: Calculate IT+TELCO+BSS Average
-- ============================================

CREATE OR REPLACE FUNCTION calculate_server_total_score(p_weekly_period_id UUID)
RETURNS DECIMAL(5,2) AS $$
DECLARE
    v_it_score DECIMAL(5,2);
    v_telco_score DECIMAL(5,2);
    v_bss_score DECIMAL(5,2);
    v_avg_score DECIMAL(5,2);
BEGIN
    -- Get IT score
    SELECT COALESCE(is2.total_score, 0) INTO v_it_score
    FROM items i
    LEFT JOIN item_scores is2 ON i.id = is2.item_id AND is2.weekly_period_id = p_weekly_period_id
    WHERE i.code = 'server_assets_it';
    
    -- Get Telco score
    SELECT COALESCE(is2.total_score, 0) INTO v_telco_score
    FROM items i
    LEFT JOIN item_scores is2 ON i.id = is2.item_id AND is2.weekly_period_id = p_weekly_period_id
    WHERE i.code = 'server_assets_telco';
    
    -- Get BSS score
    SELECT COALESCE(is2.total_score, 0) INTO v_bss_score
    FROM items i
    LEFT JOIN item_scores is2 ON i.id = is2.item_id AND is2.weekly_period_id = p_weekly_period_id
    WHERE i.code = 'server_assets_bss';
    
    -- Calculate average
    v_avg_score := (v_it_score + v_telco_score + v_bss_score) / 3;
    
    -- Update the total item score
    UPDATE item_scores 
    SET total_score = v_avg_score, calculated_at = NOW()
    WHERE item_id = (SELECT id FROM items WHERE code = 'server_assets_total')
    AND weekly_period_id = p_weekly_period_id;
    
    IF NOT FOUND THEN
        INSERT INTO item_scores (item_id, weekly_period_id, total_score, weighted_score)
        SELECT id, p_weekly_period_id, v_avg_score, 0
        FROM items WHERE code = 'server_assets_total';
    END IF;
    
    RETURN v_avg_score;
END;
$$ LANGUAGE plpgsql;

-- ============================================
-- 7. UPDATE recalculate_weekly_scores FUNCTION
-- ============================================

CREATE OR REPLACE FUNCTION recalculate_weekly_scores(p_weekly_period_id UUID)
RETURNS VOID AS $$
DECLARE
    v_object RECORD;
    v_item RECORD;
    v_category RECORD;
    v_item_score DECIMAL(5,2);
    v_category_score DECIMAL(5,2);
    v_governance_score DECIMAL(5,2) := 0;
    v_protection_score DECIMAL(5,2) := 0;
    v_operation_score DECIMAL(5,2) := 0;
    v_overall_score DECIMAL(5,2);
BEGIN
    -- Step 1: Calculate object scores from asset_security_status
    FOR v_object IN SELECT * FROM objects WHERE is_active = TRUE LOOP
        PERFORM calculate_object_score(v_object.id, p_weekly_period_id);
    END LOOP;
    
    -- Step 2: Calculate item scores from object scores
    FOR v_item IN 
        SELECT i.*, c.code as category_code 
        FROM items i 
        JOIN categories c ON i.category_id = c.id 
        WHERE i.is_active = TRUE AND i.is_calculated = FALSE
    LOOP
        SELECT COALESCE(SUM(os.coverage_score * o.weight), 0) INTO v_item_score
        FROM objects o
        LEFT JOIN object_scores os ON o.id = os.object_id AND os.weekly_period_id = p_weekly_period_id
        WHERE o.item_id = v_item.id AND o.is_active = TRUE;
        
        INSERT INTO item_scores (item_id, weekly_period_id, total_score, weighted_score)
        VALUES (v_item.id, p_weekly_period_id, v_item_score, v_item_score * v_item.weight)
        ON CONFLICT (item_id, weekly_period_id) 
        DO UPDATE SET total_score = v_item_score, weighted_score = v_item_score * v_item.weight, calculated_at = NOW();
    END LOOP;
    
    -- Step 3: Calculate IT+TELCO+BSS average
    PERFORM calculate_server_total_score(p_weekly_period_id);
    
    -- Step 4: Calculate category scores from item scores
    FOR v_category IN SELECT * FROM categories WHERE is_active = TRUE LOOP
        SELECT COALESCE(SUM(is2.weighted_score), 0) INTO v_category_score
        FROM items i
        LEFT JOIN item_scores is2 ON i.id = is2.item_id AND is2.weekly_period_id = p_weekly_period_id
        WHERE i.category_id = v_category.id AND i.is_active = TRUE AND i.is_calculated = FALSE;
        
        INSERT INTO category_scores (category_id, weekly_period_id, total_score, weighted_score)
        VALUES (v_category.id, p_weekly_period_id, v_category_score, v_category_score * v_category.weight)
        ON CONFLICT (category_id, weekly_period_id)
        DO UPDATE SET total_score = v_category_score, weighted_score = v_category_score * v_category.weight, calculated_at = NOW();
        
        -- Store for overall calculation
        CASE v_category.code
            WHEN 'governance' THEN v_governance_score := v_category_score;
            WHEN 'protection' THEN v_protection_score := v_category_score;
            WHEN 'operation' THEN v_operation_score := v_category_score;
        END CASE;
    END LOOP;
    
    -- Step 5: Calculate overall score
    v_overall_score := (v_governance_score * 0.15) + (v_protection_score * 0.55) + (v_operation_score * 0.30);
    
    INSERT INTO overall_scores (weekly_period_id, governance_score, protection_score, operation_score, total_score)
    VALUES (p_weekly_period_id, v_governance_score, v_protection_score, v_operation_score, v_overall_score)
    ON CONFLICT (weekly_period_id)
    DO UPDATE SET 
        governance_score = v_governance_score,
        protection_score = v_protection_score,
        operation_score = v_operation_score,
        total_score = v_overall_score,
        calculated_at = NOW();
END;
$$ LANGUAGE plpgsql;

-- ============================================
-- COMPLETE!
-- ============================================

SELECT 'GPO Dashboard seed data loaded successfully!' as status;
SELECT 'Categories: ' || COUNT(*) FROM categories;
SELECT 'Items: ' || COUNT(*) FROM items;
SELECT 'Objects: ' || COUNT(*) FROM objects;
SELECT 'Assets: ' || COUNT(*) FROM assets;
