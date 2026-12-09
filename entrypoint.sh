#!/bin/sh
set -e

echo "[entrypoint] ywsj-nginx-manager starting..."

# 确保目录存在
mkdir -p /data /etc/nginx/conf.d /etc/nginx/ssl /var/log/nginx /var/www/html /var/lib/nginx/body /var/lib/nginx/proxy /var/lib/nginx/fastcgi /var/lib/nginx/uwsgi /var/lib/nginx/scgi /run

# 443 兜底站需要一张证书: 首次启动生成自签名证书, 之后复用
DEFAULT_CRT=/etc/nginx/ssl/_default/fullchain.pem
DEFAULT_KEY=/etc/nginx/ssl/_default/privkey.pem
if [ ! -s "$DEFAULT_CRT" ] || [ ! -s "$DEFAULT_KEY" ]; then
    mkdir -p /etc/nginx/ssl/_default
    openssl req -x509 -nodes -newkey rsa:2048 -days 3650 \
        -subj "/CN=unconfigured.invalid" \
        -addext "subjectAltName=DNS:unconfigured.invalid" \
        -keyout "$DEFAULT_KEY" -out "$DEFAULT_CRT" 2>/dev/null \
        && echo "[entrypoint] generated self-signed cert for 443 fallback" \
        || echo "[entrypoint] WARNING: failed to generate 443 fallback cert"
fi

# 443 兜底站附加证书: 把站点已有证书挂进兜底站,
# 这样证书覆盖但未配置的域名也能握手成功(再返回 404), 不弹证书警告
CERT_SNIPPET=/etc/nginx/default-certs.conf
: > "$CERT_SNIPPET"
SEEN_FP=/tmp/.seen_cert_fp
: > "$SEEN_FP"
CERT_COUNT=0
for crt in /etc/nginx/ssl/*.cer /etc/nginx/ssl/*.crt /etc/nginx/ssl/*.pem \
           /etc/nginx/ssl/*/*.cer /etc/nginx/ssl/*/*.crt /etc/nginx/ssl/*/*.pem; do
    [ -f "$crt" ] || continue
    case "$crt" in */_default/*) continue ;; esac
    # 只处理真正的证书文件 (排除私钥/链文件), 目录式与扁平式布局都兼容
    fp=$(openssl x509 -in "$crt" -noout -fingerprint -sha256 2>/dev/null | cut -d= -f2 || true)
    [ -n "$fp" ] || continue
    base=${crt%.*}
    key=""
    for cand in "$base.key" "$(dirname "$crt")/privkey.pem" "$base.privkey.pem" "$(dirname "$crt")/key.pem"; do
        if [ -f "$cand" ]; then key="$cand"; break; fi
    done
    [ -n "$key" ] || continue
    grep -qxF "$fp" "$SEEN_FP" && continue
    echo "$fp" >> "$SEEN_FP"
    printf '    ssl_certificate     %s;\n    ssl_certificate_key %s;\n' "$crt" "$key" >> "$CERT_SNIPPET"
    CERT_COUNT=$((CERT_COUNT + 1))
done
rm -f "$SEEN_FP"
echo "[entrypoint] 兜底站附加证书: $CERT_COUNT 张"


# 检查 nginx 是否支持 stream 模块 (在改权限前以 root 执行)
if nginx -t 2>&1 | grep -q 'unknown directive "stream"'; then
    echo "[entrypoint] nginx does not support stream module, removing stream block..."
    sed -i '/^stream {/,/^}$/d' /etc/nginx/nginx.conf
fi

# 先以 root 启动 nginx (前台 daemon off, 后台运行)
nginx -t 2>/dev/null && echo "[entrypoint] nginx config OK" || echo "[entrypoint] nginx config not ready yet"
nginx -g 'daemon off;' &

# 等 nginx 启动
sleep 1

# 修复权限 (在 nginx 启动后, 给 Flask appuser 读写权限)
chown -R appuser:appgroup /data /var/www/html
mkdir -p /var/www/html/.well-known/acme-challenge
chown -R appuser:appgroup /var/www/html/.well-known
chown -R appuser:appgroup /etc/nginx
chown -R appuser:appgroup /var/log/nginx
chown -R appuser:appgroup /var/lib/nginx
chown -R appuser:appgroup /home/appuser/.acme.sh 2>/dev/null || true
chown appuser:appgroup /run/nginx.pid 2>/dev/null || true
chmod -R 755 /var/log/nginx /etc/nginx/ssl /etc/nginx/conf.d

# 确保 cron spool 目录存在
mkdir -p /var/spool/cron/crontabs
chmod 1730 /var/spool/cron/crontabs
chown root:crontab /var/spool/cron/crontabs 2>/dev/null || true

# 为 appuser 安装 acme.sh cron (每天 3:00 UTC 续期检查)
ACME_BIN="/home/appuser/.acme.sh/acme.sh"
if [ -x "$ACME_BIN" ]; then
    su -s /bin/bash appuser -c "$ACME_BIN --install-cronjob --home /home/appuser/.acme.sh" 2>/dev/null || true
    echo "[entrypoint] acme.sh cron installed"
fi

# 日志自动清理: 每小时检查一次, 保留天数/大小上限可在面板「设置 → 日志清理」调整
PY_BIN=$(command -v python3 || echo /usr/local/bin/python3)
cat > /etc/cron.d/nginx-log-cleanup <<EOF
# 每小时第 17 分执行日志轮转与超期清理 (开关与保留天数由 Web 面板控制)
17 * * * * appuser cd /app && $PY_BIN log_manager.py --auto >/dev/null 2>&1
EOF
chmod 644 /etc/cron.d/nginx-log-cleanup
echo "[entrypoint] log cleanup cron installed"

# 启动 cron 守护进程 (SSL 自动续期 + 日志清理)
echo "[entrypoint] Starting cron daemon..."
cron

# 启动 Flask
if [ "$(id -u)" = '0' ]; then
    echo "[entrypoint] Starting Flask as appuser..."
    exec gosu appuser gunicorn -w 4 -b 0.0.0.0:5000 --timeout 120 app:app
else
    echo "[entrypoint] Starting Flask..."
    exec gunicorn -w 4 -b 0.0.0.0:5000 --timeout 120 app:app
fi
