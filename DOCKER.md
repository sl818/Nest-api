# Nest 台账 · Docker 部署说明（DOCKER.md）

> 适用版本：V0.50（镜像由仓库根 `Dockerfile` 构建，编排见 `docker-compose.yml`）。
> 设计口径：**一条命令起栈 `docker compose up -d --build` + 一次浏览器安装向导 `/install/`**。
> 本方案**不写 `config.php`、不设 `NEST_CONFIG` / `NEST_APP_SECRET` / `NEST_SECRET_FILE`**；数据库由安装器建表，compose 只创建空库。

---

## 1. 前置条件

1. Docker Desktop（Windows / macOS）或 Docker Engine（Linux），带 **Docker Compose v2**（`docker compose version`）。
2. **BuildKit 可用**（`Dockerfile` 使用 heredoc 写入 nginx 配置、php-fpm 配置、crontab 与 entrypoint；Docker Desktop 默认开启；Linux 需 Docker 23+ 或设置 `DOCKER_BUILDKIT=1`）。
3. 能访问 Docker Hub（拉取 `php:8.3-fpm`、`nginx:1.27-alpine`、`mysql:8.0`）与 GitHub Releases（构建期下载 `supercronic`，固定版本 **v0.2.52** 并校验 SHA256 / SHA1）。
4. 本机默认只监听 `127.0.0.1:8080`（仅本机可访问）。如需改端口见 §4。
5. 无需 `.env` 文件：数据库变量从 **shell 环境变量**读取（不要把密码写进任何文件或本仓库）。

---

## 2. 一条命令启动

先在**同一个终端会话**里导出数据库变量（`docker compose` 每次执行都要能读到这些变量；关闭终端后需重新导出）：

### bash（Linux / macOS / Git Bash）

```bash
export MYSQL_ROOT_PASSWORD='请替换为随机强密码'
export MYSQL_PASSWORD='请替换为另一个随机强密码'
# 可选（不设置时使用默认值）：
# export MYSQL_DATABASE='nest_ledger'
# export MYSQL_USER='nest_ledger'

docker compose up -d --build
```

### PowerShell（Windows）

```powershell
$env:MYSQL_ROOT_PASSWORD = '请替换为随机强密码'
$env:MYSQL_PASSWORD = '请替换为另一个随机强密码'
# 可选（不设置时使用默认值）：
# $env:MYSQL_DATABASE = 'nest_ledger'
# $env:MYSQL_USER = 'nest_ledger'

docker compose up -d --build
```

说明：

- `MYSQL_ROOT_PASSWORD`、`MYSQL_PASSWORD` 必填（未设置时 compose 直接报错退出）；`MYSQL_DATABASE` 默认 `nest_ledger`，`MYSQL_USER` 默认 `nest_ledger`。
- **不得**把数据库密码、管理员密码、token 写进 `docker-compose.yml` 或本文档。
- 服务组成：`db`（mysql:8.0，空库，不暴露端口）、`app`（php:8.3-fpm，负责代码同步 / 自动清理 / php-fpm）、`web`（nginx:1.27-alpine，只绑定 `127.0.0.1:${NEST_HTTP_PORT:-8080}`）、`notifier`（与 app 同镜像，supercronic 定时跑到期通知）。
- 数据卷：`nest_db`（MySQL 数据）、`nest_site`（站点根：代码、`config.php`、`install.lock`、`data/`）。
- 时区：`app` / `notifier` / `db` 均为 `TZ=Asia/Shanghai`。
- 验证服务状态：`docker compose ps`（`app`、`db` 应为 `healthy`）。首次起栈 `notifier` 会每 30 秒打印「尚未检测到 install.lock…」等待安装完成，属正常现象。

---

## 3. 初始化向导（首次必做）

> 安装器 `install/index.php` 在本镜像内由 `app` 的 entrypoint 同步到站点卷。安装前请按下面顺序操作。

### 3.1 创建 `install.token`

`install.token` 只作**存在性门禁**：内容任意非空即可，**不需要**在 URL 上带 token 参数；文件必须可被 php-fpm（`www-data`）读取，建议权限 `600`、属主 `www-data`。

```bash
docker compose exec -u www-data app sh -c 'umask 077; echo "nest-install-token" > /var/www/html/install.token'
```

> **为什么必须由本文档给出这条命令**：`web` 的 nginx 对 `/install/` 做了自动门禁（`install.lock` 存在或 `install.token` 不存在时直接返回 nginx 自己的 404），因此**看不到**安装器自带的「先新建 install.token」纯文本指引。没有 token 时访问 `/install/` 只会得到 nginx 404。

### 3.2 打开安装向导（四步）

浏览器访问 `http://127.0.0.1:8080/install/`（改过端口则用实际端口）：

1. **环境检查**：应全部通过（PHP 8.3、`pdo_mysql`、`openssl`、`mbstring`、`schema.sql` 可读、站点根可写）。
2. **连接数据库**（填写**空库**参数，库名 / 用户名 / 密码与 §2 导出的变量一致）：
   - 数据库地址：`db`（容器服务名，**不要**填 127.0.0.1）
   - 端口：`3306`
   - 数据库名：`nest_ledger`（或你导出的 `MYSQL_DATABASE`）
   - 数据库用户名：`nest_ledger`（或你导出的 `MYSQL_USER`）
   - 数据库密码：你导出的 `MYSQL_PASSWORD`
   > compose **不会**用 `/docker-entrypoint-initdb.d` 导入 `schema.sql`（安装器要求空库，库里已有表会被拒绝），建表由安装器第 2 步完成。
3. **创建管理员**：用户名（3–64 位字母数字等）、密码（至少 10 位且不超过 72 字节）、站点地址（默认按当前访问地址带出 `http://127.0.0.1:8080`，用于通知与日历订阅链接；请按实际访问地址填写或修改）。完成后站点根会生成 `config.php`（`0640`，含随机 64 位 hex `app_secret` 与 `site_url`）和 `install.lock`（`0644`）。
4. **安装完成**：到达「安装完成」页即成功。**无需手工删除 `install/` 与 `install.token`**（见 3.3）。

### 3.3 安装完成后自动清理（登录可用的前提）

**为什么必须清理**：V0.46 的 `api/auth.php` 在「`install.lock` 存在**且**（`install/` 或 `install.token` 仍存在）」时，对登录 POST 返回 **`403` + `code: install_residue`**，并提示在服务器执行清理命令。容器内没有文件管理器，因此由 `app` 容器的 entrypoint 自动清理：

- **触发条件**：站点卷内存在 `/var/www/html/install.lock`（即已安装完成）。
- **动作**：删除 `/var/www/html/install/` 与 `/var/www/html/install.token`；**绝不删除** `config.php`、`install.lock`、`data/`。
- **顺序**：每次 `app` 启动时严格先做代码同步（已安装时同步会排除 `install/`，不会把它复活），再做自动清理，再 `chown`，最后降权运行 php-fpm。
- **日志**：出现 `[nest] 已检测到 install.lock，已自动清理 install/ 与 install.token`。

让清理立即生效（不用等下次重启）：

```bash
docker compose restart app
docker compose logs app | grep '已检测到 install.lock'
```

清理后验证（站点卷内 `install/` 与 `install.token` 应消失，`config.php`、`install.lock`、`data/` 仍在）：

```bash
docker compose exec app ls -a /var/www/html
```

### 3.4 登录

浏览器访问 `http://127.0.0.1:8080/`，用第 3 步创建的管理员账号登录。

---

## 4. 修改访问端口

默认只绑定 `127.0.0.1:8080`。通过环境变量 `NEST_HTTP_PORT` 覆盖（同样在导出数据库变量的同一终端中）：

```bash
export NEST_HTTP_PORT=18080
docker compose up -d
```

PowerShell：

```powershell
$env:NEST_HTTP_PORT = '18080'
docker compose up -d
```

端口始终只绑定 `127.0.0.1`（不暴露到公网）。如需公网访问，请自行在本机前置 HTTPS 反向代理（属本方案范围外）。

---

## 5. 备份与恢复（两个卷必须一起备份、一起恢复）

> **重要**：`app_secret` 保存在站点卷的 `config.php` 中，API 密钥密文保存在数据库卷的 `nest_db` 中。**必须同时备份 `nest_db` 与 `nest_site`（至少 `config.php`）**，并一起恢复；只恢复其中一个会导致历史密文无法解密。备份文件请存放在站点与数据库卷之外，且不要把备份提交到仓库。

### 5.1 备份

```bash
# 1) 数据库备份（dash 脚本在 db 容器内读取 MYSQL_* 环境变量，无需在命令行写密码）
docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump -u"$MYSQL_USER" --single-transaction --no-tablespaces --routines --triggers "$MYSQL_DATABASE"' > nest-db-backup.sql

# 2) 站点卷关键内容备份（config.php + install.lock + data/，含 data/sessions）
docker compose exec -T app sh -c 'tar czf - -C /var/www/html config.php install.lock data' > nest-site-backup.tgz
```

### 5.2 恢复

在服务栈已启动（卷已挂载）的前提下：

```bash
# 1) 恢复站点卷关键内容
docker compose exec -T app sh -c 'tar xzf - -C /var/www/html' < nest-site-backup.tgz

# 2) 恢复数据库（目标库应为空库或与备份同结构；覆盖前先停掉 notifier 避免定时任务并发写入）
docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" "$MYSQL_DATABASE"' < nest-db-backup.sql

# 3) 统一属主并重启
docker compose restart app
```

恢复后请确认 `config.php` 中的 `app_secret` 与备份时一致（**不得更换**），然后登录验证已保存的 API 密钥可正常解密显示。

---

## 6. 更新应用

容器内**不支持也不允许热更新覆盖文件**：应用内「设置 → 更新与公告」在 Docker 模式只显示本节的升级命令提示（V0.49 起登录后更新弹窗在 Docker 模式同样只显示版本提示与宿主机更新命令，不显示「立即更新」按钮，关闭同样记入服务端弹窗关闭记忆），`api/update.php` 对 `prepare` / `apply` / `rollback` 一律返回 `403 docker_update_disabled`。原因是容器内手工覆盖的代码会在下次 `app` 启动时被 entrypoint 从镜像内 `/opt/nest-src` 重新同步覆盖，且静态资源由 `web` 容器共享同一 `nest_site` 卷提供。请一律在宿主机源码目录重建镜像更新。

```bash
# 0) 进入包含 docker-compose.yml 的宿主机源码目录（同一终端会话需已按 §2 导出 MYSQL_ROOT_PASSWORD 与 MYSQL_PASSWORD）
# 若当前终端尚未导出，请先按 §2 的方式导出这两个变量再执行下面命令

# 1) 先更新宿主机源码到目标版本（例如私有仓库已配置访问权限时）：
git pull

# 2) 拉取最新基础镜像并重新构建本地 app / web 镜像（含新源码）：
docker compose build --pull

# 3) 用刚构建好的新镜像重建容器（数据卷保留，不会清空数据）：
docker compose up -d
```

说明：

- **必须先更新宿主机源码再 build**：现行 compose 使用本地 `build` 镜像（`nest-ledger-app:local` / `nest-ledger-web:local`），不是远端镜像仓库拉取的成品镜像；只执行 `docker compose pull` 或 `--pull` 基础镜像而不更新宿主机源码，构建出来的容器里仍是旧代码。若未先跑 `build --pull` 想一步重建启动，可改用 `docker compose up -d --build`（但该单条命令不带 `--pull`，不会主动拉新基础镜像）。已单独执行 `docker compose build --pull` 后紧跟 `docker compose up -d` 即可，无需重复 `--build`。
- **环境变量模型校验**：`docker-compose.yml` 对 `MYSQL_ROOT_PASSWORD` / `MYSQL_PASSWORD` 使用必填变量语法，`build` 阶段同样会校验；执行 `build` 或 `up` 前请按 §2 在当前终端会话导出同名变量（或配置同级 `.env`）。
- **数据卷不动**：`nest_db` 与 `nest_site` 在更新过程中保留。
- `app` 启动时 entrypoint 会把新代码从镜像内 `/opt/nest-src` 同步到站点卷 `/var/www/html`，并**保留** `config.php`、`install.lock`、`install.token`、`data/`。
- `install.lock` 存在时，同步会排除 `install/`（**不会复活安装入口**），并自动清理站点卷中可能残留的 `install/` 与 `install.token`。
- 更新后查看日志确认启动正常：`docker compose logs app --tail 50`、`docker compose ps`（`app` 应为 `healthy`）。在线只读检查更新与公告横幅在 Docker 模式下仍可使用。

## 7. 到期通知（notifier）

- 独立容器 `notifier` 与 `app` 同镜像，启动后先等待站点卷出现 `install.lock`（未安装完成前 `app_state` 等表不存在），之后以 `www-data` 运行 **supercronic v0.2.52**。
- 定时规则（`/etc/nest/crontab`）：`0 9,21 * * * php /var/www/html/api/notify.php`，即**每天 9:00 与 21:00 各执行一次**；容器 `TZ=Asia/Shanghai`（与设置页 `settings.tz` 默认一致）。
- **`sendTime` 门禁（既有设计，非缺陷）**：`api/notify.php` 在执行时会比较当前本地时间与设置页的「发送时间」`sendTime`（默认 `09:00`）。若你把 `sendTime` 调到**晚于 09:00**（例如 `10:00`），9:00 那次运行会因 `beforeSendTime=1` 空跑（不发送），**21:00 那次才是兜底发送**；反之调到 09:00 之前则两次都会在门禁之后执行。请按此安排 `sendTime`。
- 手动 dry-run 验证（不发送任何消息、不占锁）：

```bash
docker compose exec notifier php /var/www/html/api/notify.php --dry-run
```

正常输出两行：`NEST_NOTIFY ... locked=0 dryRun=1 ...` 与 `summary selected=...`。
- 日志：CLI 两行摘要与 `error_log` 均输出到容器日志（`docker compose logs notifier`）。

---

## 8. 密钥拓扑

- 本方案**不引入** `NEST_APP_SECRET`、`NEST_SECRET_FILE`、`NEST_CONFIG`（`NEST_CONFIG` 非空会被安装器 403 拒绝；预渲染 `config.php` 会被「已有真实配置」403 拒绝）。
- 密钥唯一来源 = 安装器第 3 步写入站点根 `config.php` 的 `app_secret`（64 位 hex）；`app` 与 `notifier` 共享同一个 `nest_site` 卷内的同一份 `config.php`，天然一致，不存在 `app_secret_mismatch`。
- 如需把密钥迁到站点根外密钥文件（`NEST_SECRET_FILE` 进阶拓扑），属于 **D1 清单外**，需额外挂载密钥文件并修改 compose，不在本方案内。
- **不得更换 `app_secret` 值**；`config.php`、`install.lock`、`data/` 由 entrypoint 保护，不会被同步覆盖或删除。

---

## 9. 已知限制

1. **容器重建会丢失 PHP 会话文件以外的一切未持久化内容**：只有 `nest_site` 卷（代码、`config.php`、`install.lock`、`data/` 含 `data/sessions`）与 `nest_db` 卷内的数据会保留；容器内 `/tmp` 等临时文件（例如安装向导会话文件、运行期临时文件）在容器重建后清除。业务登录会话保存在 `nest_site` 卷的 `data/sessions` 内，容器重建后仍保留。
2. `web` 与 `notifier` 以**只读**方式挂载站点卷；写操作（代码同步、自动清理、chown）只由 `app` 的 entrypoint 执行。
3. `assets/js/landing.js` 与 `assets/js/landing-deploy.js` 中仍存在硬编码的旧仓库地址（如部署命令中的仓库链接），属既有遗留，**不在 D1 范围**，未修改。
4. 本方案默认仅提供本机 HTTP（`127.0.0.1:8080`），不下发 HSTS；面向公网的 HTTPS / 域名 / 证书请自行用反向代理或按 `SECURITY.md` 部署。

---

## 10. 自动清理与重装恢复路径

### 10.1 自动清理判定

| 条件 | entrypoint 行为 |
|---|---|
| `install.lock` **不存在**（未安装 / 安装中） | 正常同步代码（含 `install/`）；**不删除任何文件**（不会删 `install/`、`install.token`、`config.php` 等） |
| `install.lock` **存在**（已安装） | 同步时排除 `/install`，随后删除 `install/` 与 `install.token`，打印 `[nest] 已检测到 install.lock，已自动清理 install/ 与 install.token`；`config.php`、`install.lock`、`data/` 保留 |

清理日志查看：`docker compose logs app`（每次 `app` 重启只要 `install.lock` 存在就会再执行一次并打印该行）。

### 10.2 重装步骤（需要重新走向导时）

1. 删除站点卷内的安装锁与配置（**保留** `data/` 与数据库中的数据按需自行决定）：

   ```bash
   docker compose exec app rm -f /var/www/html/install.lock /var/www/html/config.php
   ```

2. 清空数据库（删除并重建空库；安装器第 2 步要求库中无表）：

   ```bash
   docker compose exec db sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -e "DROP DATABASE IF EXISTS $MYSQL_DATABASE; CREATE DATABASE $MYSQL_DATABASE CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"'
   ```

3. 重启 `app`：因为 `install.lock` 已不存在，entrypoint 会把 `install/` 重新同步回站点卷，且**不会**触发自动清理：

   ```bash
   docker compose restart app
   ```

4. 重新创建 `install.token`（同 §3.1）：

   ```bash
   docker compose exec -u www-data app sh -c 'umask 077; echo "nest-install-token" > /var/www/html/install.token'
   ```

5. 浏览器重新访问 `http://127.0.0.1:8080/install/` 走完四步；完成后按 §3.3 重启 `app` 触发自动清理，再登录。

> 提示：`docker compose down`（**不带 `-v`**）不会删除 `nest_db` / `nest_site` 卷；`docker compose down -v` 会连同两个卷一起删除（会丢失全部数据，谨慎使用）。

---

## 11. 常用排查命令

```bash
docker compose ps                                   # 服务状态（app / db 应 healthy）
docker compose logs app --tail 80                   # php-fpm 与 entrypoint 日志（含自动清理日志）
docker compose logs web --tail 80                   # nginx 日志
docker compose logs notifier --tail 80              # supercronic 与通知 CLI 输出
docker compose exec web nginx -t                    # 校验 nginx 配置
docker compose exec app ls -a /var/www/html         # 查看站点卷内容（install/ install.token config.php install.lock data）
docker compose exec app sh -c 'grep -E "^(Name|Uid):" /proc/1/status'   # 确认 php-fpm 以 www-data(33) 运行
docker compose exec -T app date '+%F %T %Z'         # 确认时区为 CST（Asia/Shanghai）
```

> 本仓库不包含任何真实密码、密钥或 token；所有命令中的占位符请自行替换为强随机值。
