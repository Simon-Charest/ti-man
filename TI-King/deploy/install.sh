#!/usr/bin/env bash
# ********************************************************
# TI-King: install or update the game on a Debian or Ubuntu server
# ********************************************************
#
# Run from a clone of the repository (deploy.ps1 does this over SSH):
#
#   bash TI-King/deploy/install.sh --domain ti-king.slcti.ca [--email you@example.com] [--port 9940]
#
# Safe to run again for every update. It:
#   1. copies the game to /opt/ti-king and runs it as the ti-king systemd
#      service, under its own system user, on 127.0.0.1:PORT;
#   2. sets up the site in nginx, or in Apache if Apache is the web server
#      already running (nginx is installed if there is neither);
#   3. gets a Let's Encrypt certificate (webroot), renewed automatically by
#      certbot's timer, and redirects HTTP to HTTPS;
#   4. opens ports 80 and 443 if the ufw firewall is on;
#   5. when run as root through sudo, installs a root-owned copy of itself as
#      /usr/local/sbin/ti-king-install and lets the sudo user run that copy
#      (and nothing else) without a password, so later deploys need none.
#      --source names the TI-King folder to install from.

set -euo pipefail

domain=""
email=""
port=9940
app_dir=/opt/ti-king
trusted_copy=/usr/local/sbin/ti-king-install
sudoers_file=/etc/sudoers.d/ti-king-deploy
source_dir=""
service_user=ti-king
webroot=/var/www/letsencrypt

say() { printf '\n== %s\n' "$*"; }
die() { printf '\nError: %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
    case "$1" in
        --domain) domain="${2:?--domain needs a name}"; shift 2 ;;
        --email) email="${2:?--email needs an address}"; shift 2 ;;
        --port) port="${2:?--port needs a number}"; shift 2 ;;
        --source) source_dir="${2:?--source needs a folder}"; shift 2 ;;
        --version) echo "ti-king-install"; exit 0 ;;
        *) die "Unknown option: $1" ;;
    esac
done
[[ "$domain" =~ ^[A-Za-z0-9.-]+$ ]] || die "Give the site's name with --domain, for example --domain ti-king.slcti.ca"
[[ "$port" =~ ^[0-9]+$ ]] || die "--port must be a number"

self="$(readlink -f "${BASH_SOURCE[0]}")"
if [ -n "$source_dir" ]; then
    game_root="$(cd "$source_dir" && pwd)"
else
    game_root="$(cd "$(dirname "$self")/.." && pwd)"
fi
[ -f "$game_root/server/server.js" ] || die "Run this from the TI-King folder of the repository."
command -v apt-get >/dev/null 2>&1 || die "This installer supports Debian and Ubuntu (apt) only."

say "Checking sudo"
sudo -v

apt_updated=0
apt_install() {
    if [ "$apt_updated" -eq 0 ]; then
        sudo apt-get update -qq
        apt_updated=1
    fi
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@"
}

port_open() {
    (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null
}

# --- Node.js, installed for the whole system (the service cannot use one in a home folder) ---

say "Checking Node.js"
node_bin=""
for candidate in /usr/bin/node /usr/local/bin/node; do
    if [ -x "$candidate" ]; then
        node_bin="$candidate"
        break
    fi
done
if [ -z "$node_bin" ]; then
    die "Node.js 18 or later must be installed for the whole system (in /usr/bin or /usr/local/bin).
A Node.js from nvm in a home folder cannot be used by the service. For example:
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs"
fi
node_major="$("$node_bin" -p 'process.versions.node.split(".")[0]')"
[ "$node_major" -ge 18 ] || die "Node.js 18 or later is needed; $node_bin is version $("$node_bin" --version)."
echo "   $node_bin $("$node_bin" --version)"

# --- Web server: the one already running, else nginx ---

say "Checking the web server"
if systemctl is-active --quiet nginx; then
    web=nginx
elif systemctl is-active --quiet apache2; then
    web=apache2
elif command -v nginx >/dev/null 2>&1; then
    web=nginx
elif command -v apache2ctl >/dev/null 2>&1; then
    web=apache2
else
    echo "   Installing nginx"
    apt_install nginx
    web=nginx
fi
echo "   Using $web"
if ! command -v certbot >/dev/null 2>&1; then
    echo "   Installing certbot"
    apt_install certbot
fi

# --- The game service ---

say "Installing TI-King in $app_dir"
if ! id -u "$service_user" >/dev/null 2>&1; then
    sudo useradd --system --no-create-home --shell /usr/sbin/nologin "$service_user"
fi
if ! systemctl is-active --quiet ti-king && port_open; then
    die "Port $port is already in use by another program (a run-ti-king.sh still running?).
See what uses it with: sudo ss -ltnp 'sport = :$port'"
fi
sudo rm -rf "$app_dir.new"
sudo mkdir -p "$app_dir.new"
sudo cp -r "$game_root/client" "$game_root/server" "$game_root/shared" "$game_root/package.json" "$app_dir.new/"
sudo chmod -R a+rX "$app_dir.new"
sudo rm -rf "$app_dir.old"
if [ -d "$app_dir" ]; then sudo mv "$app_dir" "$app_dir.old"; fi
sudo mv "$app_dir.new" "$app_dir"
sudo rm -rf "$app_dir.old"

sudo tee /etc/systemd/system/ti-king.service >/dev/null <<EOF
# Written by TI-King's deploy/install.sh; changes are overwritten on the next deploy.
[Unit]
Description=TI-King game server
After=network.target

[Service]
Type=simple
User=$service_user
WorkingDirectory=$app_dir
ExecStart=$node_bin $app_dir/server/server.js
Environment=PORT=$port
Environment=HOST=127.0.0.1
# The high score lives in /var/lib/ti-king, which survives deploys.
StateDirectory=ti-king
Environment=TI_KING_DATA=/var/lib/ti-king
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --quiet ti-king
sudo systemctl restart ti-king

healthy() {
    "$node_bin" -e "fetch('$1').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
}
ok=0
for _ in $(seq 25); do
    if healthy "http://127.0.0.1:$port/health"; then ok=1; break; fi
    sleep 0.2
done
if [ "$ok" -ne 1 ]; then
    sudo journalctl -u ti-king -n 20 --no-pager || true
    die "The ti-king service did not start."
fi
echo "   The service answers on 127.0.0.1:$port"

# --- The site ---

cert_dir="/etc/letsencrypt/live/$domain"
ipv6=0
if [ -f /proc/net/if_inet6 ]; then ipv6=1; fi

write_nginx() {
    local tls=$1 conf
    if [ -d /etc/nginx/sites-available ]; then
        conf=/etc/nginx/sites-available/ti-king
    else
        conf=/etc/nginx/conf.d/ti-king.conf
    fi
    local listen80="    listen 80;" listen443="    listen 443 ssl;"
    if [ "$ipv6" -eq 1 ]; then
        listen80="$listen80
    listen [::]:80;"
        listen443="$listen443
    listen [::]:443 ssl;"
    fi
    # Behind a stream router on 443, the site listens locally like the router's other sites.
    if [ -n "$stream_conf" ]; then
        listen443="    listen 127.0.0.1:$tls_port ssl$stream_proxy_protocol;"
    fi
    local proxy
    proxy="    location / {
        proxy_pass http://127.0.0.1:$port;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    # The game connection stays open for the whole visit.
    location /ws {
        proxy_pass http://127.0.0.1:$port;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \"upgrade\";
        proxy_set_header Host \$host;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
    }"
    {
        echo "# Written by TI-King's deploy/install.sh; changes are overwritten on the next deploy."
        echo "server {"
        echo "$listen80"
        echo "    server_name $domain;"
        echo ""
        echo "    location /.well-known/acme-challenge/ {"
        echo "        root $webroot;"
        echo "    }"
        echo ""
        if [ "$tls" -eq 1 ]; then
            echo "    location / {"
            echo "        return 301 https://\$host\$request_uri;"
            echo "    }"
        else
            echo "$proxy"
        fi
        echo "}"
        if [ "$tls" -eq 1 ]; then
            echo ""
            echo "server {"
            echo "$listen443"
            echo "    server_name $domain;"
            echo ""
            echo "    ssl_certificate $cert_dir/fullchain.pem;"
            echo "    ssl_certificate_key $cert_dir/privkey.pem;"
            echo "    ssl_protocols TLSv1.2 TLSv1.3;"
            echo ""
            echo "$proxy"
            echo "}"
        fi
    } | sudo tee "$conf" >/dev/null
    if [ -d /etc/nginx/sites-enabled ]; then
        sudo ln -sf "$conf" /etc/nginx/sites-enabled/ti-king
    fi
    if [ "$tls" -eq 1 ] && [ -n "$stream_conf" ]; then route_stream; fi
    sudo nginx -t -q || die "nginx rejected the configuration in $conf."
    sudo systemctl reload nginx || sudo systemctl start nginx
}

# An nginx stream router that already owns port 443 and sends each name to
# its own local port (ssl_preread) gets a line for this domain in its map.
stream_conf=""
stream_proxy_protocol=""
tls_port=$((port + 1))
find_stream_router() {
    local f
    for f in /etc/nginx/streams-enabled/*.conf /etc/nginx/stream.conf /etc/nginx/conf.d/*.conf /etc/nginx/nginx.conf; do
        [ -f "$f" ] || continue
        if grep -qE "^[[:space:]]*ssl_preread[[:space:]]+on" "$f" && grep -qE "map[[:space:]]+[$]ssl_preread_server_name" "$f"; then
            stream_conf="$f"
            if grep -qE "^[[:space:]]*proxy_protocol[[:space:]]+on" "$f"; then stream_proxy_protocol=" proxy_protocol"; fi
            return
        fi
    done
}

route_stream() {
    local entry="        $domain 127.0.0.1:$tls_port;  # TI-King, added by TI-King's deploy/install.sh"
    local escaped="${domain//./\\.}"
    if grep -qE "^[[:space:]]*$escaped[[:space:]]+127\\.0\\.0\\.1:$tls_port;" "$stream_conf"; then return; fi
    echo "   Adding $domain to the stream router in $stream_conf"
    sudo cp -p "$stream_conf" "$stream_conf.before-ti-king"
    # Replace an older line for the domain, or add one at the top of the map.
    sudo sed -i "/^[[:space:]]*$escaped[[:space:]]/d" "$stream_conf"
    sudo sed -i "/map[[:space:]]*[$]ssl_preread_server_name/a\\
$entry" "$stream_conf"
    if ! sudo nginx -t -q; then
        sudo cp -p "$stream_conf.before-ti-king" "$stream_conf"
        die "nginx rejected the stream router after adding $domain; $stream_conf was restored."
    fi
}

# nginx keeps its old configuration when a reload fails (a port already taken,
# for instance), so check the certificate it really serves for the domain.
check_https() {
    command -v openssl >/dev/null 2>&1 || return 0
    local i
    for i in $(seq 15); do
        if echo | openssl s_client -connect 127.0.0.1:443 -servername "$domain" 2>/dev/null |
            openssl x509 -noout -ext subjectAltName 2>/dev/null | grep -q "DNS:$domain"; then
            echo "   HTTPS serves the certificate for $domain"
            return 0
        fi
        sleep 0.3
    done
    sudo tail -n 15 /var/log/nginx/error.log 2>/dev/null || true
    die "HTTPS on this server does not serve the certificate for $domain yet (see the nginx errors above)."
}

write_apache() {
    local tls=$1 conf=/etc/apache2/sites-available/ti-king.conf
    sudo a2enmod -q proxy proxy_http proxy_wstunnel headers rewrite ssl >/dev/null
    local proxy="    ProxyPreserveHost On
    ProxyPass /ws ws://127.0.0.1:$port/ws
    ProxyPassReverse /ws ws://127.0.0.1:$port/ws
    ProxyPass / http://127.0.0.1:$port/
    ProxyPassReverse / http://127.0.0.1:$port/"
    {
        echo "# Written by TI-King's deploy/install.sh; changes are overwritten on the next deploy."
        echo "<VirtualHost *:80>"
        echo "    ServerName $domain"
        echo "    Alias /.well-known/acme-challenge/ $webroot/.well-known/acme-challenge/"
        echo "    <Directory \"$webroot/.well-known/acme-challenge/\">"
        echo "        Require all granted"
        echo "    </Directory>"
        echo "    ProxyPass /.well-known/acme-challenge/ !"
        if [ "$tls" -eq 1 ]; then
            echo "    RewriteEngine On"
            echo "    RewriteCond %{REQUEST_URI} !^/\\.well-known/acme-challenge/"
            echo "    RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [R=301,L]"
        else
            echo "$proxy"
        fi
        echo "</VirtualHost>"
        if [ "$tls" -eq 1 ]; then
            echo ""
            echo "<VirtualHost *:443>"
            echo "    ServerName $domain"
            echo "    SSLEngine on"
            echo "    SSLCertificateFile $cert_dir/fullchain.pem"
            echo "    SSLCertificateKeyFile $cert_dir/privkey.pem"
            echo "    RequestHeader set X-Forwarded-Proto https"
            echo "$proxy"
            echo "</VirtualHost>"
        fi
    } | sudo tee "$conf" >/dev/null
    sudo a2ensite -q ti-king >/dev/null
    sudo apache2ctl configtest >/dev/null 2>&1 || { sudo apache2ctl configtest || true; die "Apache rejected the configuration in $conf."; }
    sudo systemctl reload apache2 || sudo systemctl start apache2
}

write_site() {
    if [ "$web" = nginx ]; then write_nginx "$1"; else write_apache "$1"; fi
}

if [ "$web" = nginx ]; then find_stream_router; fi

if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
    say "Opening ports 80 and 443 in ufw"
    sudo ufw allow 80/tcp >/dev/null
    sudo ufw allow 443/tcp >/dev/null
fi

sudo mkdir -p "$webroot"
if ! sudo test -f "$cert_dir/fullchain.pem"; then
    say "Getting a Let's Encrypt certificate for $domain"
    if ! getent hosts "$domain" >/dev/null; then
        die "$domain does not resolve yet. Create a DNS A record for it pointing to this server's
public address, wait for it to resolve, then deploy again."
    fi
    write_site 0
    email_args=(--register-unsafely-without-email)
    if [ -n "$email" ]; then email_args=(-m "$email"); fi
    sudo certbot certonly --webroot -w "$webroot" -d "$domain" \
        --non-interactive --agree-tos "${email_args[@]}" \
        --deploy-hook "systemctl reload $web" ||
        die "certbot could not get the certificate. Check that $domain points to this server
and that ports 80 and 443 reach it from the internet (router port forwarding)."
fi

say "Configuring $web for https://$domain/"
write_site 1
check_https

# Passwordless deploys: only a root-owned copy of this script may run without
# a password; a copy in a home folder could be changed by anyone using it.
if [ "$(id -u)" -eq 0 ] && [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ]; then
    say "Allowing $SUDO_USER to deploy without a password"
    if [ "$self" != "$trusted_copy" ]; then
        install -m 0755 -o root -g root "$self" "$trusted_copy"
    fi
    rule_tmp="$(mktemp)"
    echo "$SUDO_USER ALL=(root) NOPASSWD: $trusted_copy" > "$rule_tmp"
    if visudo -cqf "$rule_tmp"; then
        install -m 0440 -o root -g root "$rule_tmp" "$sudoers_file"
        echo "   $SUDO_USER may run $trusted_copy without a password"
    else
        echo "   visudo rejected the rule; deploys will keep asking for the password" >&2
    fi
    rm -f "$rule_tmp"
fi

say "Done: TI-King is installed for https://$domain/"
