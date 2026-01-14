# GPO Dashboard Security Configuration

## Overview

This directory contains security configurations for the GPO Dashboard:

1. **WAF (Web Application Firewall)** - OWASP ModSecurity CRS
2. **iptables** - Network-level access restrictions

## Architecture

```
Internet
    │
    ▼
iptables (allow only 202.152.255.0/24)
    │
    ▼
WAF (OWASP ModSecurity + Nginx) :8080
    │
    ▼
Frontend (Nginx) :80 [internal]
    │
    ▼
Backend (Node.js) :3001 [internal]
```

## WAF Configuration

The WAF is configured in `../waf/` directory:

- `nginx.conf` - Main Nginx configuration with security headers
- `conf.d/default.conf` - Server block with ModSecurity enabled
- `modsecurity.d/modsecurity-override.conf` - Custom ModSecurity rules
- `modsecurity.d/bad-user-agents.txt` - Blocked user agents

### WAF Features

- OWASP Core Rule Set (CRS) with Paranoia Level 1
- SQL Injection protection
- XSS protection
- Path traversal protection
- Rate limiting (10 req/s general, 1 req/s login)
- Security headers (CSP, X-Frame-Options, etc.)
- Audit logging

### Viewing WAF Logs

```bash
# Access logs
docker logs gpo-waf

# ModSecurity audit log
docker exec gpo-waf cat /var/log/modsecurity/audit.log

# Or mount the volume and view directly
docker volume inspect gpo-dashboard_modsec_logs
```

## iptables Configuration

### Quick Setup

```bash
# Apply rules (restricts port 8080 to 202.152.255.0/24)
sudo ./iptables-rules.sh

# Remove rules (opens port 8080 to all)
sudo ./iptables-remove.sh
```

### Persistent Rules

To make rules survive reboot:

```bash
# On Debian/Ubuntu
sudo apt install iptables-persistent
sudo cp iptables.rules /etc/iptables/rules.v4
sudo systemctl enable netfilter-persistent

# Or manually restore on boot
sudo iptables-restore < iptables.rules
```

### Viewing Blocked Connections

```bash
# View blocked attempts in syslog
sudo grep 'GPO-BLOCKED' /var/log/syslog

# Real-time monitoring
sudo tail -f /var/log/syslog | grep 'GPO-BLOCKED'
```

## Modifying Allowed IPs

To change the allowed network:

1. Edit `iptables-rules.sh` and change `ALLOWED_NETWORK`
2. Edit `iptables.rules` and change the `-s` parameter
3. Re-run the setup script

To add additional allowed networks:

```bash
# Add to GPO_WEB chain
sudo iptables -I GPO_WEB 1 -s NEW.NETWORK.0.0/24 -j ACCEPT
```

## Troubleshooting

### Can't access the site

1. Check if your IP is in the allowed range:
   ```bash
   # Your public IP
   curl ifconfig.me
   ```

2. Check iptables rules:
   ```bash
   sudo iptables -L GPO_WEB -n -v
   ```

3. Temporarily disable restrictions:
   ```bash
   sudo ./iptables-remove.sh
   ```

### WAF blocking legitimate requests

1. Check ModSecurity audit log for the rule ID
2. Add exclusion in `modsecurity-override.conf`
3. Restart WAF: `docker-compose restart waf`

### Emergency Access

If locked out:
1. Use console access (not SSH)
2. Run: `sudo iptables -F GPO_WEB`
3. This clears all web restrictions
