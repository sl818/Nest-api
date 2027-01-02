# Nest台账

官方订阅与 API 中转站的管理台账：记录订阅 / 中转站的接入地址、加密保存的 API 密钥、额度卡余额、用量类型与货源分组、付费周期与到期提醒、模型目录与站点图标，支持 JSON 备份导入导出。

版本发布与安装包下载：见下方「下载与安装」与 [GitHub Releases 下载页](https://github.com/sl818/Nest-api-releases/releases/tag/V0.52)。

## 下载与安装（当前版本 V0.52）

- **Releases 下载页**：[https://github.com/sl818/Nest-api-releases/releases/tag/V0.52](https://github.com/sl818/Nest-api-releases/releases/tag/V0.52)（版本说明、实测 SHA256 与历史版本）。
- **全新安装包（含新版安装向导）**：国内推荐 jsDelivr 直链 [下载 nest-ledger-full.zip](https://cdn.jsdelivr.net/gh/sl818/Nest-api-releases@V0.52/packages/V0.52/nest-ledger-full.zip)；GitHub 备用 [nest-ledger-full.zip](https://github.com/sl818/Nest-api-releases/releases/download/V0.52/nest-ledger-full.zip)。含 `install/index.php` 与 `schema.sql`，供首次建站使用（上传解压到站点根目录，按下方「部署（宝塔）」步骤完成安装，装完立即删除 `install/` 与 `install.token`）。
- **更新包（已装站点升级 / 在线热更新）**：jsDelivr 直链 [下载 nest-ledger-update.zip](https://cdn.jsdelivr.net/gh/sl818/Nest-api-releases@V0.52/packages/V0.52/nest-ledger-update.zip)；GitHub 备用 [nest-ledger-update.zip](https://github.com/sl818/Nest-api-releases/releases/download/V0.52/nest-ledger-update.zip)。不含 `install/`，覆盖不影响 `config.php`；已装站点手工升级用它，**切勿**用完整包覆盖已安装站点。
- **Docker 部署**：直接克隆源码仓 `https://github.com/sl818/Nest-api`（根目录已含 `Dockerfile`、`docker-compose.yml` 与 [DOCKER.md](DOCKER.md)）。两个 zip 发布包**不含** Docker 编排文件，请勿用 zip 当 Docker 构建上下文。

## 技术栈

- 前端：原生 HTML / CSS / JavaScript，无框架、无构建
- 后端：PHP 8（PDO）+ MySQL + Nginx（宝塔面板部署）
- 单用户，账号密码登录；API 密钥以 AES-256-GCM 加密存于服务器，列表只返回脱敏值

## 文档

| 文档 | 内容 |
|---|---|
| [SECURITY.md](SECURITY.md) | 部署安全清单：服务器密钥管理（默认标准拓扑为 `config.php` 的 `app_secret`；`NEST_APP_SECRET` / `NEST_SECRET_FILE` 为可选进阶）、备份隔离、MySQL 最小权限、验证命令与审计响应 |

## 部署（宝塔）

1. 新建站点（PHP 8.1+、MySQL 5.7/8.0），申请 SSL 并开启强制 HTTPS；在宝塔新建一个**空的** MySQL 数据库（字符集 utf8mb4）。
2. 下载并上传**完整包**（`nest-ledger-full.zip`，含 `install/`、`schema.sql`、`api/`、`assets/`、`index.html`）：下载入口统一为 Releases 下载页 `https://github.com/sl818/Nest-api-releases/releases` 或 jsDelivr 完整包直链 `https://cdn.jsdelivr.net/gh/sl818/Nest-api-releases@V0.52/packages/V0.52/nest-ledger-full.zip`（国内服务器/网络推荐 jsDelivr 直链，具体版本 tag、SHA256 与实测大小以 Releases 页正文为准）。将完整包上传到站点根目录并解压（**不要**直接上传整个仓库目录，以免带入 `.git/`、`tests/`、`config.php` 等敏感或非运行文件）。
3. 在站点根目录创建 `install.token`（权限 `600`，内容任意非空一行即可）：安装向导只校验该文件存在且非空。`config.php` 不用手写——向导第 3 步会原子生成（含 64 位 hex `app_secret`，权限 `0640`，不回显）；`app_secret` 默认就保存在 `config.php`（标准拓扑，无需迁移），`config.example.php` 仍保留为配置模板，可选进阶的 `NEST_APP_SECRET` / `NEST_SECRET_FILE` 与后续迁移见 [SECURITY.md](SECURITY.md) §2。
4. Nginx 站点配置加入以下规则（**安装前**直接用这份规则，不要给 `/install/` 写任何 `location` 规则；装完删掉 `install/` 与 `install.token` 后再追加三条拒绝规则；每次修改后执行 `nginx -t && nginx -s reload`）：
   ```nginx
   server_tokens off;

   # Let's Encrypt / 宝塔 SSL 自动续期验证目录。
   # 必须用 ^~ 且写在点文件规则（location ~ /\.）之前：
   # 正则 location 优先级高于普通前缀，顺序写错会导致验证目录被拦截、证书约 90 天后续期失败。
   location ^~ /.well-known/acme-challenge/ { allow all; }

   # 敏感文件与目录拒绝访问（返回 404，不暴露存在性）
   location = /config.php { deny all; return 404; }
   location ~* \.(sql|zip|md|bak|orig|log|ini)$ { deny all; return 404; }
   location ~* \.(sqlite3?|db)$ { deny all; return 404; }
   location ^~ /data/ { deny all; return 404; }
   location ~ /\. { deny all; return 404; }

   # 安装前不要为 /install/ 写 location 规则（精确匹配会绕过 fastcgi_pass，拒绝规则会堵死向导）：
   # 安装完成并删除 install/ 与 install.token 后，在此处追加下面三条，其余规则不变：
   # location = /install.token { deny all; return 404; }
   # location = /install.lock { deny all; return 404; }
   # location ^~ /install/ { deny all; return 404; }

   client_max_body_size 8m;
   ```
5. 浏览器访问 `https://你的域名/install/`，按向导四步完成：**环境检查**（含 openssl 与 mbstring 阻断、curl 提示、运行期密钥环境变量残留检查）→ **数据库**（只连接上面的空库并导入 `schema.sql`，不创建库；失败按错误码给出中文原因）→ **管理员**（用户名 3–64 位、密码至少 10 位（按字符计）且不超过 72 字节双确认（bcrypt 只校验前 72 字节，中文字符按 3 字节计）、站点地址可改；站点地址写入 `config.php` 的 `site_url`，支持子目录前缀，新装按当前访问地址自动带出默认值）→ **完成页**（给出整段可复制 Nginx 配置与验证清单、计划任务两版脚本、默认 `config.php` 密钥存放说明与可选进阶迁移步骤）。安装入口门禁顺序：`install.lock` 存在（已安装锁定）、`NEST_CONFIG` 非空、站点已有真实 `config.php` 均优先返回 `403`（已安装态即使没有 token 也是 `403`）；仅在未安装且 `install.token` 缺失 / 为空时返回 `404` 并显示一行创建 `install.token` 的 `text/plain` 纯文本指引（程序不自建 token，指引不替代 token 门禁本身）。完成后**立即删除服务器上的 `install/` 目录与站点根的 `install.token`**，并在 Nginx 规则块追加 `location = /install.token { deny all; return 404; }`、`location = /install.lock { deny all; return 404; }`、`location ^~ /install/ { deny all; return 404; }`，执行 `nginx -t && nginx -s reload`。登录后可在「设置 → 部署安全自检」再核对敏感路径是否均返回 404。
6. 登录站点；首次登录可把本机旧版台账导入服务器。
7. 上线后可用只读命令验收：`curl -sI https://你的域名/.git/config`、`curl -sI https://你的域名/schema.sql`、`curl -sI https://你的域名/SECURITY.md` 均应返回 `404`；`curl -sI https://你的域名/.well-known/acme-challenge/` 应可访问（不得被点文件规则拦截）；删除 `install/` 后 `curl -sI https://你的域名/install/` 应为 `404`。

## 升级与数据库权限

- 升级包下载：从 Releases 下载页 `https://github.com/sl818/Nest-api-releases/releases` 或 jsDelivr 更新包地址 `https://cdn.jsdelivr.net/gh/sl818/Nest-api-releases@<版本tag>/packages/<版本>/nest-ledger-update.zip` 获取更新包；将更新包解压覆盖站点根目录（**勿覆盖** `config.php`）→ 重新登录，`nest_ensure_schema()` 会自动补列 / 建索引。
- **在线热更新与公告（随包含该功能的版本提供）**：登录后「设置 → 更新与公告」可检查更新与查看/关闭公告；启用宝塔在线升级时按「下载并准备更新（验签/暂存/备份，不改站点文件）→ 立即更新（覆盖并健康检查，失败自动回滚）→ 需要时可回滚」执行，覆盖与回滚需新鲜会话验证（过期输入当前密码即可自动继续）。服务端只接受白名单 HTTPS 更新源（默认内置双源：jsDelivr 在前、GitHub raw 在后按序回退；亦可用 `config.php` 可选数组 `update_manifest_urls` 覆盖）与内嵌 Ed25519 公钥签名的清单，绝不接受页面传入任意 URL。包下载主地址为 jsDelivr 版本 tag 固定地址，并按内置候选顺序自动换源重试（每候选独立核 `sha256` 与大小）。
- **存量 V0.47 用户更新源切换**：若服务器访问 GitHub raw 连接重置导致 V0.47 检查更新失败，可在 `config.php` 返回数组中临时加一行 `'update_manifest_urls' => ['https://cdn.jsdelivr.net/gh/sl818/Nest-api-releases@main/update.json'],`（只改更新源、不动 `app_secret`），点「检查更新」走 jsDelivr 在线升级；升到带双源内置的新版本后删除该行或改为 `[]` 即回退内置双源。也可手工下载 jsDelivr 更新包覆盖一次完成切换。从首个带在线热更新的旧版（如 V0.46）升级该首个版本仍需手工上传 `nest-ledger-update.zip`（更新包）解压覆盖（带 `assets/`、不碰 `config.php`）。**切勿把含 `install/` 的完整包覆盖到已安装站点**（`install.lock` 与 `install/` 同时存在会触发 `install_residue` 拒绝登录）。热更新不会写入 `config.php`、`install*`、`data/` 或 `.user.ini`；松散备份在站点内 `data/update/` 下（不含 `config.php`），务必保证 Nginx `location ^~ /data/ { deny all; return 404; }` 生效，详见 [SECURITY.md](SECURITY.md) §5.9。
- **Docker 部署**：不支持容器内在线覆盖（服务端硬拒），按 [DOCKER.md](DOCKER.md) §6 在宿主机更新源码后执行 `docker compose build --pull && docker compose up -d` 重建镜像。
- **登录后更新弹窗（V0.49 起）**：登录进入首页后会在后台静默检查更新（先读本地缓存状态；缓存缺失或超过 15 分钟才后台检查，失败静默不打扰，不阻塞登录与首页渲染），有新版本或未读公告时自动弹窗：显示版本号、包大小、公告标题与正文（纯文本），按钮「立即更新」「稍后再说」。点「立即更新」在弹窗内按阶段完成 下载中 → 验签 → 备份 → 覆盖 → 完成 并自动刷新页面；失败显示原因可「重试」或「关闭」。点「稍后再说」、关闭按钮、ESC 或遮罩只收起本次弹窗、不写服务端关闭记忆——只要还有未升的新版或未过期公告，每次刷新页面和重新登录都会再次弹出；升级成功后服务端记录「已升版本」、关闭公告记录「已读公告」（键 `upd.popup.dismiss`，只记这两类），升完新版或公告过期 / 已读后不再弹；与设置页原有「更新与公告」入口及公告关闭互不影响。Docker 版弹窗只提示版本信息与宿主机重建命令，不显示「立即更新」按钮。
- **热更新文件属主提示**：若站点目录或文件属主为 `root`（热更新提示权限不足或预检拒绝），请先在宝塔终端执行 `chown -R www:www <站点目录>`（例如 `/www/wwwroot/你的域名`）再重试热更新；`.user.ini` 报错可忽略（该文件通常设置了防篡改属性，不参与热更新写入）。
- **站点地址（`site_url`，V0.46 起通知直达链接依赖）**：新装由安装向导第 3 步自动写入 `config.php`，默认按当前访问地址带出（根目录 `https://域名`，子目录 `https://域名/子目录`，末尾斜杠可有可无）。**存量升级**若 `config.php` 中没有 `site_url`，建议手工补填 `'site_url' => 'https://你的域名[/子目录]',`（该键非密钥、不影响加密配置，**不要改 `app_secret`**）；不补填时 Web 触发仍按当前请求域名与子目录生成绝对链接，但计划任务 CLI 没有请求上下文，通知正文会省略「直达链接」行（不会输出相对路径）。
- **升级期间**需临时授予数据库账号 `CREATE`、`INDEX`、`ALTER` 权限：`nest_ensure_schema()` 在版本升级时可能执行 `CREATE TABLE IF NOT EXISTS`、`CREATE INDEX`、`ALTER TABLE`（补列 / 扩展额度精度）；升级完成并确认功能正常后**收回**这些权限，日常运行只保留 `SELECT`、`INSERT`、`UPDATE`、`DELETE`。
- 若账号只有 DML 权限，自动迁移语句会被拒绝（代码只记录日志并继续运行），可能导致新列缺失、升级后功能异常。账号创建与授权示例见 [SECURITY.md](SECURITY.md) §4。

## 服务器备份最小方案

以下为最小可用示例（占位值请全部替换；**不要**在脚本或命令行历史中写真实密码与加密口令）：

```bash
# 备份目录（按实际修改）与当天文件名
BACKUP_DIR=/path/to/backup
DAY=$(date +%F)

# 1) 导出数据库（密码用 ~/.my.cnf 或交互输入，不要写进命令行）
mysqldump --single-transaction --routines --triggers \
  -h 127.0.0.1 -u <db_user> -p <db_name> | gzip > "$BACKUP_DIR/nest-$DAY.sql.gz"

# 2) 用 openssl 加密备份（口令交互输入；口令与备份分开保管）
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
  -in "$BACKUP_DIR/nest-$DAY.sql.gz" -out "$BACKUP_DIR/nest-$DAY.sql.gz.enc"
rm -f "$BACKUP_DIR/nest-$DAY.sql.gz"
chmod 600 "$BACKUP_DIR/nest-$DAY.sql.gz.enc"

# 3) 恢复时先解密再导入
# openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
#   -in "$BACKUP_DIR/nest-$DAY.sql.gz.enc" -out "$BACKUP_DIR/nest-$DAY.sql.gz"
# gunzip -c "$BACKUP_DIR/nest-$DAY.sql.gz" | mysql -h 127.0.0.1 -u <db_user> -p <db_name>
```

注意：

- 数据库备份包含密文 Key、记录、审计与登录尝试，属敏感数据，必须加密存放；加密口令与备份文件分开保管。
- **服务器密钥（默认 `config.php` 的 `app_secret`；可选进阶的 `NEST_APP_SECRET` / `NEST_SECRET_FILE`）与数据库备份、站点备份不得放在同一条备份链 / 同一个云盘目录**；站点备份与数据库备份必须排除 `config.php`（以及任何根外密钥文件）；加密口令一旦与备份一起泄露，等同于密钥泄露。
- 更完整的备份隔离、恢复演练与部署检查清单见 [SECURITY.md](SECURITY.md) §3–§6。

## 目录速览

```
index.html            页面结构与装配
install/              首次建站安装向导（install/index.php，仅完整包包含，不进更新包）
assets/css/           样式（01-base … 35-security-selfcheck、36-update-center、37-update-popup、modules）
assets/js/            脚本（01-config … 12-init，以及 favicon、models、security-selfcheck、update-center、update-popup 等功能模块）
api/                  后端接口（bootstrap、auth、records、backup、favicon、models、probe、notify-core、notify-settings、calendar-ics、notify、update、update-core）
tools/                打包与签名脚本（pack.py：生成并校验更新包与完整包；sign-update.mjs：维护者离线签名 update.json，不进 zip）
config.example.php    配置模板
schema.sql            MySQL 建表脚本
```

安全部署细节见 [SECURITY.md](SECURITY.md)，Docker 部署见 [DOCKER.md](DOCKER.md)。

## 许可

本项目以 [MIT License](LICENSE) 开源。
