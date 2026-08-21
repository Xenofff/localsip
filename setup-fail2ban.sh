#!/usr/bin/env bash
set -euo pipefail

echo "==> 1. Creating /var/log/asterisk on host..."
mkdir -p /var/log/asterisk
touch /var/log/asterisk/messages
chmod 644 /var/log/asterisk/messages

echo "==> 2. Installing fail2ban and iptables..."
if command -v apt-get &>/dev/null; then
    apt-get update -y && apt-get install -y fail2ban iptables
elif command -v yum &>/dev/null; then
    yum install -y epel-release && yum install -y fail2ban iptables
fi

echo "==> 3. Configuring /etc/fail2ban/jail.local..."
cat << 'EOF' > /etc/fail2ban/jail.local
[DEFAULT]
bantime  = 1d
findtime = 10m
maxretry = 3
backend  = auto

[asterisk]
enabled  = true
filter   = asterisk
port     = 51843
protocol = udp
logpath  = /var/log/asterisk/messages
action   = iptables-multiport[name=asterisk, port="51843", protocol=udp]
EOF

echo "==> 4. Starting and enabling Fail2ban..."
systemctl enable --now fail2ban
systemctl restart fail2ban

echo "==> 5. Verifying Fail2ban Asterisk Jail Status..."
fail2ban-client status asterisk || true

echo "==> Done! Fail2ban protection is active on port 51843/udp."
