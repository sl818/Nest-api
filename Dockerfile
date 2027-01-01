# Nest-API（Nest 台账）镜像
# app 阶段：php:8.3-fpm（php-fpm + rsync 同步 + 安装完成自动清理 + supercronic 通知调度）
# web 阶段：nginx:1.27-alpine（静态资源 + fastcgi + 安全响应头 + /install/ 门禁）

FROM php:8.3-fpm AS app

ENV TZ=Asia/Shanghai \
    SUPERCRONIC_VERSION=v0.2.52 \
    SUPERCRONIC_SHA256=e618162b8c48b42027460defcfebf68349011c99c65e263a9965623a035be48f \
    SUPERCRONIC_SHA1=ceb24d8f00dd413eae87e7ff0b3b10d065acbf98

RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends rsync tzdata ca-certificates curl; \
    rm -rf /var/lib/apt/lists/*; \
    ln -snf "/usr/share/zoneinfo/${TZ}" /etc/localtime; \
    echo "${TZ}" > /etc/timezone; \
    docker-php-ext-install pdo_mysql; \
    curl -fsSL -o /usr/local/bin/supercronic "https://github.com/aptible/supercronic/releases/download/${SUPERCRONIC_VERSION}/supercronic-linux-amd64"; \
    echo "${SUPERCRONIC_SHA256}  /usr/local/bin/supercronic" | sha256sum -c -; \
    echo "${SUPERCRONIC_SHA1}  /usr/local/bin/supercronic" | sha1sum -c -; \
    chmod 0755 /usr/local/bin/supercronic; \
    mkdir -p /etc/nest /opt/nest-src /var/www/html; \
    rm -f /usr/local/etc/php-fpm.d/www.conf /usr/local/etc/php-fpm.d/www.conf.default /usr/local/etc/php-fpm.d/docker.conf /usr/local/etc/php-fpm.d/zz-docker.conf

COPY <<'EOF' /usr/local/etc/php/conf.d/zz-nest.ini
date.timezone = Asia/Shanghai
expose_php = Off
display_errors = Off
log_errors = On
error_log = /proc/self/fd/2
memory_limit = 256M
upload_max_filesize = 8M
post_max_size = 8M
EOF

# fpm 池配置：master 以 www-data(33) 非 root 运行，因此不得写 user/group；日志走 stderr，pid 放 /tmp
COPY <<'EOF' /usr/local/etc/php-fpm.d/zz-nest.conf
[global]
error_log = /proc/self/fd/2
log_limit = 8192
daemonize = no
pid = /tmp/php-fpm.pid

[www]
listen = 9000
pm = dynamic
pm.max_children = 10
pm.start_servers = 2
pm.min_spare_servers = 1
pm.max_spare_servers = 4
clear_env = no
catch_workers_output = yes
decorate_workers_output = no
php_admin_value[error_log] = /proc/self/fd/2
php_admin_flag[log_errors] = on
EOF

# 通知调度 crontab（容器 TZ=Asia/Shanghai，9:00 与 21:00 各一次）
COPY <<'EOF' /etc/nest/crontab
0 9,21 * * * php /var/www/html/api/notify.php
EOF

# 入口脚本：以 root 启动，严格按「同步代码 -> 安装完成后自动清理 -> chown -> 降权 exec」顺序执行
COPY --chmod=0755 <<'EOF' /usr/local/bin/nest-entrypoint.sh
#!/bin/sh
set -eu

SITE_ROOT=/var/www/html
SRC_DIR=/opt/nest-src
MODE="${1:-app}"

if [ "$(id -u)" != "0" ]; then
    echo "[nest] 错误：entrypoint 需以 root 启动（用于同步代码、自动清理与降权），当前 uid=$(id -u)，启动失败。" >&2
    exit 1
fi

if [ ! -d "$SITE_ROOT" ]; then
    echo "[nest] 错误：站点根目录 $SITE_ROOT 不存在，启动失败。" >&2
    exit 1
fi

# Docker 注入的 stdout/stderr 是 root 属主的管道，降权后进程无法按路径重新打开 /proc/self/fd/2；
# 把管道属主交给 www-data，使非 root 运行的 php-fpm / CLI 的 error_log = /proc/self/fd/2 可用。
# 注意：本行不得对 chown 做 2>/dev/null 等重定向，否则子进程的 /proc/self/fd/2 会指向重定向目标而非管道。
if ! chown www-data:www-data /proc/self/fd/1 /proc/self/fd/2; then
    echo "[nest] 警告：无法将 stdout/stderr 管道属主交给 www-data，php-fpm 日志可能无法输出。" >&2
fi

if [ "$MODE" = "notifier" ]; then
    # 通知容器只读挂载站点卷：不写卷，仅等待安装完成（install.lock 出现）后再启动 supercronic
    while [ ! -f "$SITE_ROOT/install.lock" ]; do
        echo "[nest] 尚未检测到 $SITE_ROOT/install.lock（站点未安装完成），30 秒后重试…"
        sleep 30
    done
    echo "[nest] 已检测到 install.lock，启动通知调度（supercronic）。"
    exec setpriv --reuid=33 --regid=33 --clear-groups supercronic /etc/nest/crontab
fi

# 站点根可写性检查（app 容器负责同步 / 自动清理 / chown / 安装器写 config.php；不可写则启动失败，不静默降级）
if [ ! -w "$SITE_ROOT" ]; then
    echo "[nest] 错误：站点根目录 $SITE_ROOT 不可写，启动失败。" >&2
    exit 1
fi

# ---- 1) 同步代码：永不覆盖 / 永不删除 config.php、install.lock、install.token、data/ ----
# --delete 默认不删除被排除项；严禁使用 --delete-excluded。
# install.lock 存在（已安装）时额外排除 /install，防止同步把安装入口复活；并在第 2 步自动清理。
if [ -f "$SITE_ROOT/install.lock" ]; then
    rsync -a --delete \
        --exclude='/config.php' \
        --exclude='/nest.config.php' \
        --exclude='/install.lock' \
        --exclude='/install.token' \
        --exclude='/data/' \
        --exclude='/install' \
        "$SRC_DIR/" "$SITE_ROOT/"
else
    rsync -a --delete \
        --exclude='/config.php' \
        --exclude='/nest.config.php' \
        --exclude='/install.lock' \
        --exclude='/install.token' \
        --exclude='/data/' \
        "$SRC_DIR/" "$SITE_ROOT/"
fi

# ---- 2) 安装完成后自动清理：仅在 install.lock 存在时删除 install/ 与 install.token ----
# 必须在同步之后执行；api/auth.php 在 install.lock 存在且 install/ 或 install.token 残留时
# 对登录 POST 返回 403 install_residue，不清理将无法登录。
# 绝不得删除 config.php、install.lock、data/。
if [ -f "$SITE_ROOT/install.lock" ]; then
    rm -rf "$SITE_ROOT/install"
    rm -f "$SITE_ROOT/install.token"
    echo "[nest] 已检测到 install.lock，已自动清理 install/ 与 install.token"
fi

# ---- 3) 站点根属主交给 www-data（安装器 is_writable($ROOT) 与 php-fpm 写 data/sessions 依赖）----
chown -R www-data:www-data "$SITE_ROOT"

# ---- 4) 降权到 www-data(uid/gid 33) 后 exec php-fpm ----
if command -v setpriv >/dev/null 2>&1; then
    exec setpriv --reuid=33 --regid=33 --clear-groups php-fpm
else
    exec su -s /bin/sh www-data -c 'exec php-fpm'
fi
EOF

# 构建时复制仓库内容到镜像内代码源目录（运行时文件由 .dockerignore 排除）
COPY . /opt/nest-src/

# 首次运行（卷为空）时 Docker 会用镜像 /var/www/html 内容播种卷；entrypoint 仍会执行一次全量同步
RUN cp -a /opt/nest-src/. /var/www/html/

WORKDIR /var/www/html
EXPOSE 9000
ENTRYPOINT ["/usr/local/bin/nest-entrypoint.sh"]
CMD ["app"]

# =========================================================
# web 阶段：nginx 静态资源 + fastcgi + 安全头 + 门禁
# =========================================================
FROM nginx:1.27-alpine AS web

ENV TZ=Asia/Shanghai

RUN set -eux; \
    apk add --no-cache tzdata; \
    ln -snf "/usr/share/zoneinfo/${TZ}" /etc/localtime; \
    echo "${TZ}" > /etc/timezone; \
    rm -f /etc/nginx/conf.d/default.conf

# 说明：
# - 安全响应头（与宝塔线上正式版一致，本地 http 不下发 HSTS）只在 server 层写；
#   任何 location 内都不得另写 add_header，否则该 location 会丢失 server 层全部安全头。
# - 静态缓存用 expires（不是 add_header），不会破坏安全头继承。
# - /install/ 门禁：install.lock 存在或 install.token 不存在一律 nginx 直接 404（短路安装器自身的 403 / 纯文本指引）。
COPY <<'EOF' /etc/nginx/conf.d/default.conf
server {
    listen 80;
    server_name _;
    server_tokens off;

    root /var/www/html;
    index index.html;
    client_max_body_size 8m;

    # ===== 安全响应头（server 层统一发送）=====
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;

    # 敏感文件拒绝访问（不暴露存在性）
    location = /config.php { deny all; return 404; }
    location = /nest.config.php { deny all; return 404; }
    location = /install.token { deny all; return 404; }
    location = /install.lock { deny all; return 404; }
    location = /schema.sql { deny all; return 404; }

    # 安装向导自动门禁（nginx 只读挂载同一卷，按文件存在性短路）
    location = /install {
        return 301 /install/;
    }
    location ^~ /install/ {
        if (-f /var/www/html/install.lock) {
            return 404;
        }
        if (!-f /var/www/html/install.token) {
            return 404;
        }
        rewrite ^/install/$ /install/index.php last;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        fastcgi_pass app:9000;
    }

    # ICS 日历订阅（精确匹配优先；保留 query string；本 location 内不得写 add_header）
    location = /calendar.ics {
        rewrite ^ /api/calendar-ics.php last;
    }

    # 静态资源缓存（js/css max-age=43200，与宝塔一致；用 expires 避免丢失 server 层安全头）
    location ~* \.(?:js|css)$ {
        expires 12h;
        try_files $uri =404;
    }

    # 拒绝目录 / 扩展名 / 点文件
    location ^~ /data/ { deny all; return 404; }
    location ^~ /.git/ { deny all; return 404; }
    location ^~ /tests/ { deny all; return 404; }
    location ^~ /tools/ { deny all; return 404; }
    location ^~ /任务提示词/ { deny all; return 404; }
    location ~* \.(?:md|sql|zip|bak|orig|log|ini|txt)$ { deny all; return 404; }
    location = /api/ { return 404; }

    # 点文件（保留 ACME 验证目录）
    location ^~ /.well-known/ { allow all; }
    location ~ /\. { deny all; return 404; }

    # PHP 接口（两容器内站点根路径一致，均为 /var/www/html）
    location ~ \.php$ {
        try_files $uri =404;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        fastcgi_pass app:9000;
    }

    location / {
        try_files $uri $uri/ =404;
    }
}
EOF
