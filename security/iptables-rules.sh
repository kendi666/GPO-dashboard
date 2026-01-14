#!/bin/bash
# ============================================
# GPO Dashboard - iptables Security Rules
# ============================================
# SCOPE: Web Application Only (Port 8080)
#
# This script configures iptables to restrict access to the
# GPO Dashboard web application. It does NOT affect:
# - SSH access (port 22)
# - Database connections
# - Other services
#
# Rules applied:
# 1. Allow web access (port 8080) only from 202.152.255.0/24
# 2. Allow localhost connections
# 3. Maintain established connections
# 4. Log and drop unauthorized web access attempts
#
# IMPORTANT: Run this script with sudo
# WARNING: Make sure you have console access before running!
# ============================================

set -e

# Configuration
ALLOWED_NETWORK="202.152.255.0/24"
WEB_PORT="8080"
SSH_PORT="22"

echo "============================================"
echo "GPO Dashboard - iptables Configuration"
echo "============================================"
echo ""
echo "This will restrict web access to: $ALLOWED_NETWORK"
echo "Web port: $WEB_PORT"
echo ""

# Check if running as root
if [ "$EUID" -ne 0 ]; then
    echo "ERROR: Please run as root (sudo)"
    exit 1
fi

# Backup current rules
echo "[1/6] Backing up current iptables rules..."
iptables-save > /tmp/iptables-backup-$(date +%Y%m%d-%H%M%S).rules
echo "      Backup saved to /tmp/iptables-backup-*.rules"

# Flush existing rules for the web port (be careful not to flush everything)
echo "[2/6] Preparing iptables rules..."

# Create a new chain for web traffic filtering
iptables -N GPO_WEB 2>/dev/null || iptables -F GPO_WEB

# Define rules in the GPO_WEB chain
echo "[3/6] Configuring allowed network rules..."

# Allow from the specified network
iptables -A GPO_WEB -s $ALLOWED_NETWORK -j ACCEPT

# Log and drop everything else
iptables -A GPO_WEB -j LOG --log-prefix "GPO-BLOCKED: " --log-level 4
iptables -A GPO_WEB -j DROP

# Apply the chain to incoming web traffic
echo "[4/6] Applying rules to web port $WEB_PORT..."

# Remove old rules if they exist (ignore errors)
iptables -D INPUT -p tcp --dport $WEB_PORT -j GPO_WEB 2>/dev/null || true

# Add the rule
iptables -I INPUT -p tcp --dport $WEB_PORT -j GPO_WEB

# Ensure localhost is always allowed
echo "[5/6] Ensuring localhost access..."
iptables -C INPUT -i lo -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -i lo -j ACCEPT

# Ensure established connections are maintained
iptables -C INPUT -m state --state ESTABLISHED,RELATED -j ACCEPT 2>/dev/null || \
    iptables -I INPUT 2 -m state --state ESTABLISHED,RELATED -j ACCEPT

echo "[6/6] Rules applied successfully!"
echo ""
echo "============================================"
echo "Current iptables rules for web port:"
echo "============================================"
iptables -L GPO_WEB -n -v
echo ""
echo "============================================"
echo "Summary:"
echo "============================================"
echo "- Web port $WEB_PORT is now restricted to $ALLOWED_NETWORK"
echo "- Localhost access is allowed"
echo "- Established connections are maintained"
echo "- Blocked attempts are logged to syslog"
echo ""
echo "To view blocked attempts:"
echo "  sudo grep 'GPO-BLOCKED' /var/log/syslog"
echo ""
echo "To remove these rules:"
echo "  sudo iptables -D INPUT -p tcp --dport $WEB_PORT -j GPO_WEB"
echo "  sudo iptables -F GPO_WEB"
echo "  sudo iptables -X GPO_WEB"
echo ""
echo "To restore backup:"
echo "  sudo iptables-restore < /tmp/iptables-backup-YYYYMMDD-HHMMSS.rules"
