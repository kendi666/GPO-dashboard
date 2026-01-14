#!/bin/bash
# ============================================
# GPO Dashboard - Remove iptables Rules
# ============================================
# This script removes the GPO web access restrictions
# ============================================

set -e

WEB_PORT="8080"

echo "Removing GPO iptables rules..."

# Remove the INPUT rule
iptables -D INPUT -p tcp --dport $WEB_PORT -j GPO_WEB 2>/dev/null || echo "INPUT rule not found (already removed?)"

# Flush and delete the chain
iptables -F GPO_WEB 2>/dev/null || echo "Chain GPO_WEB not found"
iptables -X GPO_WEB 2>/dev/null || echo "Chain GPO_WEB not found"

echo "Done! Web port $WEB_PORT is now open to all traffic."
echo ""
echo "Current INPUT rules:"
iptables -L INPUT -n -v | head -20
