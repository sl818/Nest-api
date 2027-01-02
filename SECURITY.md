# 部署与安全清单（SECURITY）

> 适用版本：Nest-API（Nest 台账）单用户自托管部署（宝塔 + Nginx + PHP 8 + MySQL）。
> 本文只写部署与运维约定，不包含任何真实密钥、密码或 API Key；所有示例值均为占位符。
> 配套文档：[AGENTS.md](AGENTS.md)（开发约定）、[SITE_MAP.md](SITE_MAP.md)（文件与接口地图）。

## 1. 概览与威胁模型

### 1.1 系统形态

- 单用户（首个管理员由安装向导 `install/index.php` 创建，装完必须删除 `install/` 与站点根的 `install.token`），账号密码登录。
- 数据全部在服务器 MySQL（`nest_ledger` 库）；前端不把业务数据写入 `localStorage`（仅主题缓存键 `nest-theme` 与一次性旧版迁移读取）。
- 台账保存的 API 密钥在服务端以字段级 **AES-256-GCM** 加密后入库（`records.api_key_enc`，格式 `v1:` + base64(iv12 + tag16 + ciphertext)）；列表接口只返回 `hasKey` 与脱敏串 `api_key_mask`，唯一返回明文的是 `api/records.php` 的 `action:'reveal'`（且需登录、CSRF、新鲜会话、并写入 `audit_logs` 的 `key_reveal` 事件）。
- 加密主密钥由服务器密钥 `app_secret` 经 `hash('sha256', $secret, true)` 派生；服务器密钥的**默认标准拓扑是 `config.php` 的 `app_secret`**（安装向导自动写入），PHP-FPM 环境变量与站点根外密钥文件为可选进阶，详见 §2。

### 1.2 应用层访问控制（当前已实现）

| 控制项 | 说明 |
|---|---|
| 登录鉴权 | 受保护接口未登录统一返回 `401 {"ok":false,"code":"unauthorized"}` |
| CSRF | 写操作校验 `X-CSRF-Token` 与 `$_SESSION['csrf']`（`hash_equals`），失败 403 `bad_csrf` |
| 密码存储 | `password_hash(..., PASSWORD_DEFAULT)`（PHP 8.3 下为 bcrypt）；登录成功时按需 `password_needs_rehash` 自动升级；新密码至少 10 位（按字符计）且不超过 72 字节（bcrypt 只校验前 72 字节，中文字符按 3 字节计）；存量密码登录不受影响 |
| 会话 | 登录 / 改密后 `session_regenerate_id(true)`；Cookie `HttpOnly` + `SameSite=Lax` + HTTPS 下 `Secure`；闲置超过 `session_idle`（默认 7200 秒 = 2 小时）自动登出 |
| 会话存储与 GC | `nest_start_session()` 在 `session_start()` 之前设置 `session.gc_maxlifetime = session_idle + 60` 秒，确保 PHP 会话回收不早于应用层闲置登出；会话文件保存在站点根内 `data/sessions/`（自动创建 0700；Nginx `location ^~ /data/ { deny all; return 404; }` 拒绝外部访问，`data/` 不入库、不进更新包）；目录创建失败或不可写时回退 PHP 默认 `save_path` 并写 `error_log`，不中断请求、不回显路径 |
| 会话版本 | `app_state.session_epoch`：改密后递增，其他已登录会话下一次请求即 401 失效 |
| 新鲜会话（再验证） | 查看明文密钥、导出备份等敏感操作要求距上次登录 / 再验证不超过 `reauth_window`（默认 600 秒）；过期返回 403 `reauth_required`，前端弹 `#reauthDialog` 要求重新输入当前密码 |
| 登录限流 | IP（`login_max_attempts`，默认 5）与用户名（`login_max_user_attempts`，默认 5）双维度，窗口 `login_window`（默认 900 秒）内失败达阈值返回 429 `rate_limited`，统一文案「尝试次数过多，请稍后再试」（不区分账号是否存在）；登录、再验证 `reauth`、导出二次验证、备份解密 `decrypt` 共用同一口径，锁定写 `lockout` 审计；窗口到期自动解锁 |
| 导出保护 | `api/backup.php` 的 `GET` 在任何鉴权前直接 405；`POST action:'export'` 需登录 + CSRF + 当前登录密码二次验证（同样受双维度限流）；默认加密导出 `.nestbak`（PBKDF2-SHA256 600000 次 + AES-256-GCM，每次随机 salt16 / iv12 / tag16）；明文 JSON 导出必须显式 `ackPlain:true`；`decrypt` 先做双维度锁定检查（锁定返回 429 `rate_limited` + `lockout` 审计），校验失败统一 400 固定文案、计 `login_attempts` 失败并写 `decrypt_fail`（成功不写 `login_attempts`）；导入失败不回显数据库异常原文 |
| 出站请求（SSRF） | 抓图标 / 读模型目录统一走 `nest_http_get()`：仅 http(s)、逐跳校验目标解析到公网地址、限制重定向次数（≤3）、响应体积与超时；`allow_private_fetch` 生产必须 `false` |
| 审计日志 | `audit_logs`（`created_at` / `ip` / `event` / `detail`），成功与失败关键动作均记录，`detail` 截断且不写密码、口令、密文、明文 Key |
| 输入与输出 | 输出用户内容过 `esc()`；接口统一 JSON 并带 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store` |
| 公开日历订阅端点 | `api/calendar-ics.php` 为公开只读例外：无需登录 / 不启会话（无 Set-Cookie），凭独立 64 hex `ics_token` 访问；无 / 空 / 错 / 数组 token 统一返回 404 空 body（不暴露存在性），仅 GET（其余 405 空 body）；只返回订阅名与到期日等日历事件，不含密钥 / 金额 / 账号，不写审计日志与通知日志 |
| 安装入口残留阻断登录（V0.45） | `api/auth.php` 的 `action=login` **最前置检查**：`install.lock` 存在**且**（`install/` 目录或 `install.token` 存在）→ `403` + `code=install_residue`，早于 `nest_login_cfg()` / 限流 / 用户名读取 / 审计，**不写 `login_attempts`**；返回提示含 `rm -rf <站点根>/install && rm -f <站点根>/install.token` 清理命令；清理后刷新登录即可恢复；`action=session` 响应键集合不变；前端只在登录卡错误区展示该提示、不自行判定；Docker 入口自动清理归 D 轮 |

### 1.3 数据层边界（必须明确）

- 上述措施防的是**未授权访问、会话/CSRF、暴力破解、跨站与 SSRF、误操作与事后追溯**。
- 服务端以对称密钥加密 API Key，但**服务器 root 沦陷、PHP-FPM 配置被读、`app_secret` 与数据库同时泄露**时，攻击者可用密钥解密全部 Key——应用层对称加密**无法防御**这种情形。
- 要覆盖该情形需要 KMS / 硬件密钥库或「客户端口令模式」（导出与查看都在浏览器端加解密），属于 Phase 2 规划（见 §8）。
- 因此部署侧必须做到：服务器密钥与数据库 / 站点备份**不同链存放**、磁盘与快照加密、MySQL 最小权限、及时删除 `install/` 与 `install.token`（并确认历史入口 `api/setup.php` 已删除）、收紧配置访问。

## 2. 密钥管理

### 2.1 `app_secret` 的三种来源与优先级

**默认标准拓扑：`config.php` 的 `app_secret`。** 安装向导（`install/index.php`）会把随机生成的 64 位 hex `app_secret` 直接写入站点根 `config.php`，首次建站后即可直接运行，无需任何环境变量或迁移步骤；站点备份与数据库备份**必须排除 `config.php`**，且 Nginx `location = /config.php { deny all; return 404; }` 必须生效。

**可选进阶**：仅当需要把密钥移出站点根时，才改用 PHP-FPM 环境变量 `NEST_APP_SECRET`（§2.2）或站点根外 `NEST_SECRET_FILE` 指向的密钥文件（§2.3）；迁移步骤见 §2.4。运行期读取顺序与三态语义保持不变。

`api/bootstrap.php` 的 `nest_app_secret()` 按以下顺序读取（兼容旧部署与可选进阶；先命中的非空项生效，不回退）：

1. 环境变量 `NEST_APP_SECRET`（trim 后非空即使用；优先级最高）；
2. 环境变量 `NEST_SECRET_FILE` 指向的文件：
   - 读取失败（文件不存在 / 无权限 / `open_basedir` 限制）→ 返回 `500 {"ok":false,"code":"no_secret","error":"服务器密钥文件无法读取（NEST_SECRET_FILE）"}`，不会回退到 `config.php`；
   - 文件内容 trim 后为空 → 视为未配置，继续回退到 `config.php`；
   - Unix 下文件权限过宽（`fileperms & 0077 != 0`，即组 / 其他用户有任意权限）只写 `error_log('[nest] secret file permission too open')` 警告，不阻断运行；
3. `config.php` 的 `app_secret`（**默认标准拓扑**，新装站默认写在这里）。

所有来源统一要求：**至少 32 位随机字符串**（推荐 64 位十六进制，`php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"`）。不足 32 位返回 `500 {"ok":false,"code":"no_secret","error":"服务器未配置 app_secret（需至少 32 位随机字符串，可用环境变量 NEST_APP_SECRET 或 NEST_SECRET_FILE）"}`；任何错误信息都不回显密钥内容。

> 私密性要求：密钥不得写入仓库、`CHANGELOG.md`、工单、聊天记录、应用日志、站点备份包或数据库备份包。更新包 `nest-ledger-update.zip` 不含 `config.php`，也不含任何密钥。

### 2.2 可选进阶方式 A：宝塔 PHP-FPM 环境变量

> 仅当需要把密钥移出站点根时选用；默认标准拓扑仍是 `config.php` 的 `app_secret`。迁移前须确认 `NEST_APP_SECRET` / `NEST_SECRET_FILE` 环境变量未残留，否则安装向导会在第 1 步提示（读不到或过短则阻断）。

1. 把**现有** `config.php` 里的 `app_secret` 值原样复制出来（迁移阶段不要重新生成，原因见 §2.4）。
2. 宝塔面板 → 软件商店 → PHP-8.3 → 设置 → 配置修改（对应文件通常为 `/www/server/php/83/etc/php-fpm.conf` 的 `[www]` 段，以实际环境为准），加入：

   ```ini
   [www]
   env[NEST_APP_SECRET] = 替换为现有64位十六进制密钥
   ```

   保存后重载 PHP-FPM（宝塔面板「服务 → PHP-FPM-8.3 → 重载」，或命令行 `/etc/init.d/php-fpm-83 reload`，以实际服务名为准）。
3. 验证正常后，再按 §2.4 删除 `config.php` 中的 `app_secret` 行。

> `env[...]` 写在 PHP-FPM 池配置中；注意 PHP-FPM 配置本身属于服务器敏感文件，不要打包进站点备份，也不要提交到仓库。该变量只注入 PHP-FPM 子进程，命令行 PHP 不会自动继承（手工 CLI 脚本需自行 `export NEST_APP_SECRET=...` 或改用方式 B）；是否生效以浏览器验证（§2.4 第 3 步）和错误日志为准。

### 2.3 可选进阶方式 B：站点根目录之外的独立密钥文件

> 同样是可选进阶（默认标准拓扑为 `config.php` 的 `app_secret`）。文件放在站点根目录之外（Nginx 无法通过 URL 访问），例如 `/www/wwwroot/nest.example.com.secret`（站点根为 `/www/wwwroot/nest.example.com`）：

```bash
# 写入现有密钥（内容仅密钥一行；不要多写注释或其它字符）
printf '%s\n' '替换为现有64位十六进制密钥' > /www/wwwroot/nest.example.com.secret
chown www:www /www/wwwroot/nest.example.com.secret
chmod 600 /www/wwwroot/nest.example.com.secret
```

在 PHP-FPM 池配置（`[www]` 段）设置路径并重载 PHP-FPM：

```ini
[www]
env[NEST_SECRET_FILE] = /www/wwwroot/nest.example.com.secret
```

要求：

- 权限 600 或 640（属主 `www:www`）；权限过宽会写 `error_log('[nest] secret file permission too open')` 警告（不阻断，但日志应无此条）。
- 文件必须在站点根目录之外；不要放在 `assets/`、`api/`、`data/` 等可被访问目录。
- 若 PHP 启用了 `open_basedir`，需要把该文件路径加入允许列表，否则读取失败返回 `no_secret`。

### 2.4 从 `config.php` 迁移到环境变量 / 根外文件（可选进阶）

**默认无需迁移**：标准拓扑就是 `config.php` 的 `app_secret`。仅当决定采用根外密钥来源时，按以下步骤操作。

**核心原则：先配置并验证新来源，再从 `config.php` 删除旧行；迁移时把 `config.php` 中现有的 `app_secret` 原值复制过去，不要重新生成。** 因为 `app_secret` 变化后，之前用旧密钥加密的 `api_key_enc` 将无法解密。

1. **备份**：先把服务器上的 `config.php` 复制到安全位置（仅管理员可读，例如 `/root/nest-config-backup-YYYYMMDD.php`，权限 600，不要放在站点目录或备份包中）。
2. **配置新来源**：按 §2.2 或 §2.3 设置 `NEST_APP_SECRET` / `NEST_SECRET_FILE`，值必须与现有 `config.php` 的 `app_secret` 完全一致（注意首尾空白会被 trim）。
3. **先验证（此时 `config.php` 仍保留旧行）**：
   - 重载 PHP-FPM 后登录台账；
   - 打开任意一条已保存 Key 的记录，点击显示密钥，应能正常显示明文（说明 `nest_decrypt` 正常）；`api/records.php` 的 `reveal` 成功会在 `audit_logs` 写入 `key_reveal`；
   - 新建或编辑一条记录保存 Key（说明 `nest_encrypt` 正常）；
   - 检查 PHP / Nginx 错误日志中无 `no_secret`、无 `secret file permission too open`。
4. **移除旧行**：确认第 3 步通过后，从 `config.php` 删除 `'app_secret' => ...` 这一行，保持其余配置不变；检查 `config.php` 权限最小化（例如 `chmod 640 /www/wwwroot/nest.example.com/config.php`，属主 `www:www`），且 Nginx 拒绝访问（§5）。
5. **移除后复验**：再次重载 PHP-FPM / 刷新页面，重复第 3 步（显示旧 Key、保存新 Key、导出加密备份并解密验证），并确认错误日志无 `no_secret`。
6. **可选收紧**：若不再需要 `config.php`，可继续把数据库配置也移到根外（`NEST_CONFIG` 指向根外配置文件，见 §5）。

**回退步骤（迁移失败或误删时）**：

- 若新来源已验证但删除 `config.php` 行后报 `500 code=no_secret`：先检查 PHP-FPM `env[...]` 是否在 `[www]` 段、是否重载、`NEST_SECRET_FILE` 路径是否拼写正确且 `www` 可读；也可先把第 1 步备份的 `app_secret` 原值临时放回 `config.php` 恢复服务，再排查新来源。
- 若误删后未配置新来源：把原 `app_secret` 原样放回 `config.php` 即可恢复（**不要生成新密钥**，否则旧 Key 无法解密）。
- 若已经用新密钥写入过新密文，再换回旧密钥会导致这些新密文无法解密：恢复被覆盖前的 `config.php`/env 值，或对受影响记录重新录入 Key。

### 2.5 轮换说明（当前限制）

当前版本没有密钥版本号与多密钥回退：**更换 `app_secret` 会导致所有历史密文无法解密**（`reveal` 返回 404「该记录没有保存密钥，或密钥无法解密」类提示）。若确需轮换，须先在旧密钥下导出明文备份（明文导出需显式确认且务必离线加密保管），更换密钥后重新导入，并销毁明文文件。密钥版本化 / 轮换 / KMS 属 Phase 2（§8）。

### 2.6 首次建站（`install/index.php` 安装向导）与 `app_secret` 校验说明

**首次建站入口为 `install/index.php` 安装向导**：自包含单文件（不 require `bootstrap.php` 与任何站点内 PHP），位于 `install/`、只在完整包内提供、**不进更新包**，装完必须删除 `install/` 与站点根的 `install.token`。原一次性初始化入口 **`api/setup.php` 已于 I 轮删除**，历史部署请确认 `curl -sI https://<域名>/api/setup.php` 返回 `404`。

- **门禁顺序（也是安全语义）**：① `install.lock` 存在（`403` 极简拒绝页，已安装锁定）→ ② 环境变量 `NEST_CONFIG` 非空（`403`，避免根外配置被站点根 `config.php` 遮蔽）→ ③ 站点根 `config.php` 或上一级 `nest.config.php` 存在且不含 `CHANGE_ME`（`403`，已有真实配置）→ ④ `install.token` 不存在 / 不可读 / trim 后为空 → `404` + `Content-Type: text/plain; charset=utf-8` 一行纯文本指引（在站点根与 `index.html` 同级新建 `install.token`、内容任意非空、权限 600、保存后刷新；不启会话、不发 `Set-Cookie`、移除 `X-Powered-By`、`no-store` / `noindex`，不含路径与版本，**程序绝不自建 token**；指引不替代 token 门禁本身）→ ⑤ 全部通过后才开启独立安装会话 `nest_install_sid`（`HttpOnly` + `SameSite=Lax`，HTTPS 下 `Secure`）。已安装态（`install.lock` 或真实 `config.php`）**即使没有 token 也返回 `403` 而非 `404`**。
- **四步流程**：1 环境检查（PHP ≥ 7.4 / `pdo_mysql` / `openssl` / `mbstring`（两者缺失均阻断：`openssl` 为 API 密钥加密、加密备份、通知密钥解密依赖；`mbstring` 为管理员密码按字符计数依赖，缺失时守卫回退会退化为字节口径，缺失去宝塔 PHP 设置 → 安装扩展开启后刷新本页）/ session / JSON / `random_bytes` / `schema.sql` 可读 / 站点根可写；`curl` 缺失仅提示不阻断（缺失时官网图标抓取、模型目录获取、接通测试与 Server酱通知将报错，SMTP 邮箱通知不依赖 curl）；`data/sessions` 为纯说明行，首次访问时自动创建 0700；检查 `NEST_APP_SECRET` / `NEST_SECRET_FILE` 残留：任一非空提示「运行期将优先使用该来源，安装器写入的 config.php 可能被绕过」，`NEST_SECRET_FILE` 读不到或任一来源值长度 < 32 阻断，且绝不回显任何密钥值、不读取 `config.php` 的 `app_secret`）→ 2 数据库（在宝塔新建空库，只连库不建库；`SHOW TABLES` 非空即拒绝；按 `;` 导入 `schema.sql`；连接失败按 PDO 驱动错误码 `$e->errorInfo[1]` 分类为中文原因：1045 账号或密码错误 / 1049 数据库不存在 / 2002、2003 无法连接 / 其它通用并提示清空该库，不回显 PDO 原文、SQLSTATE、主机、库名、账号、密码）→ 3 管理员（`username` 3–64 位 + 密码至少 10 位（按字符计，`mb_strlen`）且不超过 72 字节（`strlen`，bcrypt 只校验前 72 字节，中文字符按 3 字节计）双确认 + `site_url` 白名单 `http(s)://host[:port]`，事务内保证 `users` 唯一）→ 4 完成页。
- **CSRF**：第 2 / 3 步 POST 均校验会话内 CSRF（`hash_equals`，失败 400 固定文案）。
- **原子写 `config.php`**：先写临时文件 `config.<hex>.php`（**以 `.php` 结尾**，避免 `rename` 窗口内被 Nginx 当静态文件下载）→ `LOCK_EX` → `chmod 0640` → `rename` 为站点根 `config.php` → `include` 写后自检；自检失败立即 `@unlink` 回滚本次 `config.php` 再报错（避免重试被「已有真实配置」门禁挡住）。固定顺序：先 `config.php`，再 `install.lock`。
- **密钥生成与不回显**：`app_secret` 由安装器 `random_bytes(32)` 生成 64 位 hex 直接写入 `config.php`，**绝不在页面、日志、会话或错误中回显**；完成页只显示管理员用户名与站点地址，并给出：整段可复制 Nginx 配置（`server_tokens off;`、ACME 放行、`/config.php` / `/install.token` / `/install.lock` / `/install/` / 扩展名 / `data/` / 点文件拒绝、`/calendar.ics` 重写、`client_max_body_size 8m;`，附 `curl -sI` 验证清单；文案区分安装阶段不得为 `/install/` 写拒绝规则，本页为装完后配置）、计划任务两版可复制脚本（默认版直接读取 `config.php` 的 `app_secret`，无 `export`；进阶版在已迁到根外密钥文件时增加 `export NEST_SECRET_FILE=...`；PHP 路径取 `PHP_BINDIR . '/php'`，严禁使用 `PHP_BINARY`，建议每天 9:00 与 21:00 各一次）、密钥存放说明（默认留在 `config.php`；根外密钥文件 / `env[NEST_SECRET_FILE]` 为可选进阶，保留「**不得更换密钥值**」与「站点备份与数据库备份必须排除 `config.php`」两条红线）。
- **错误回显**：数据库连接 / 建表 / 写配置失败只回固定中文文案（PDO 原文只进 `error_log`），第 2 步失败时非敏感字段回填会话（不含数据库密码）；建表中途失败可能残留部分数据表（MySQL DDL 隐式提交），通用文案提示先清空该库再重试。错误列表不含提交的 host / name / user 原值，不回显 PDO 原文 / SQLSTATE / 账号 / 密码。

运行期（日常请求与 CLI 通知）的密钥校验口径未变：`api/bootstrap.php` 的 `nest_app_secret_or_null()` 返回 `ok` / `unconfigured` / `unreadable` / `too_short` 四种结果，`nest_app_secret()` 复用该单一实现，因此 §2.1 的**三种来源（环境变量 `NEST_APP_SECRET`、`NEST_SECRET_FILE` 指向的密钥文件、`config.php` 的 `app_secret`）任选其一均可运行**（默认标准拓扑为 `config.php` 的 `app_secret`，其余两种为可选进阶）。

| `reason` | 触发条件 | 运行期行为（`nest_app_secret()` / `nest_app_secret_or_null()`） |
|---|---|---|
| `ok` | 按 §2.1 优先级取到 ≥32 位密钥 | 正常加密 / 解密 |
| `unconfigured` | 三处来源都**没有给出非空值**（含空密钥文件、空白环境变量、`config.php` 未填 `app_secret`） | `nest_app_secret()` 以 `500` + `code=no_secret` 退出；`nest_app_secret_or_null()` 返回 `unconfigured`（通知 CLI 向 STDERR 输出固定中文原因并 `exit(1)`，不泄锁） |
| `unreadable` | `NEST_SECRET_FILE` 已设置但**读不到**（不存在 / 无权限 / `open_basedir` 限制） | **报错阻断、不回退 `config.php`**（`500` `no_secret` / CLI `app_secret_unavailable:unreadable`） |
| `too_short` | 某一来源给出了非空值但**长度不足 32 位** | 单独判 `too_short`、**不回退下一来源**（`500` `no_secret` / CLI `app_secret_unavailable:too_short`） |

说明：

- **任一来源给出非空值后不再回退下一来源**：例如 `NEST_APP_SECRET` 只有 20 位时直接判 `too_short`，不会继续读取密钥文件或 `config.php`。
- **`unreadable` 必须阻断、不得回退 `config.php`**：若 `NEST_SECRET_FILE` 因路径拼写、权限或 `open_basedir` 暂时读不到就退回 `config.php` 里的另一把密钥，日后修好密钥文件时运行期会改用文件内密钥，届时用 `config.php` 密钥写入的旧密文全部解不开；请先修正 `NEST_SECRET_FILE`（路径 / 权限 / `open_basedir`）。
- **空密钥文件（trim 后为空）视为未配置**，继续回退到 `config.php`；**空白环境变量（如 `'   '`）视为未设置**；Unix 下密钥文件权限过宽只写 `error_log` 告警、不阻断（§2.1）。
- 失败时 `nest_app_secret()` 仍以 `500` + `code=no_secret` 退出；`nest_app_secret_or_null()` 自身永不退出。

> 无论用哪种密钥来源，装完都必须立即删除 `install/` 与站点根的 `install.token`，并在 Nginx 追加 `location = /install.token` / `location = /install.lock` / `location ^~ /install/` 拒绝规则（§5.1）；`api/setup.php` 已删除，历史部署请确认 `curl -sI https://<域名>/api/setup.php` 返回 `404`。

## 3. 备份与恢复（宝塔）

### 3.1 必须隔离的内容

| 内容 | 位置 | 是否可进入备份 |
|---|---|---|
| 站点代码（`index.html`、`api/`、`assets/` 等） | 站点根目录 | 可（建议从 Git 或 `nest-ledger-update.zip` 重建） |
| `config.php`（数据库密码等） | 站点根目录 | **禁止**进入站点备份与网盘同步 |
| `NEST_SECRET_FILE` 密钥文件 | 站点根目录之外 | **禁止**进入站点备份与数据库备份链 |
| `NEST_APP_SECRET` | PHP-FPM 配置 | **禁止**把 PHP-FPM 配置打包进站点备份 / 网盘 |
| MySQL 数据库 `nest_ledger` | MySQL 数据目录 / 宝塔数据库备份 | 需单独备份，并加密存储 |
| 明文导出 JSON / `.nestbak` | 管理员本地 | 用完即删 / 离线加密保管，不放在服务器站点目录 |

> 关键原则：**服务器密钥与数据库备份、站点备份不得放在同一条备份链 / 同一个云盘目录 / 同一台不受信的存储上；站点备份与数据库备份必须排除 `config.php`（以及可选进阶使用的根外密钥文件）**。默认标准拓扑下 `app_secret` 就在 `config.php` 内，因此保底隔离对象是 `config.php`；采用可选进阶后还需排除根外密钥文件与 PHP-FPM 配置。单独拿到数据库备份只能看到 `api_key_enc` 密文；单独拿到站点备份不应包含任何密钥。

### 3.2 宝塔计划任务要点

- 站点备份：宝塔「计划任务 → 备份网站」默认会打包整个站点目录，若站点目录里还有 `config.php`，需要在备份前移除 / 使用自定义脚本排除；推荐做法：
  - 方案一（推荐）：**仅用宝塔备份数据库**，站点代码由私有 Git 仓库（或 `nest-ledger-update.zip`）恢复，站点目录不放 `config.php` 的副本；`config.php` 单独安全保管（如密码管理器）。
  - 方案二：自定义备份脚本，显式排除 `config.php` 与任何密钥文件，示例（路径按实际修改，不要把脚本放在站点根目录下）：

    ```bash
    #!/bin/bash
    set -euo pipefail
    ROOT=/www/wwwroot/nest.example.com
    OUT=/www/backup/nest-site-$(date +%F).tar.gz
    tar -C "$ROOT" --exclude='./config.php' --exclude='./.git' --exclude='./data' -czf "$OUT" .
    chmod 600 "$OUT"
    ```

- 数据库备份：宝塔「计划任务 → 备份数据库」选择 `nest_ledger`；导出文件包含密文 Key、记录、审计与登录尝试，属敏感数据，必须加密存储（见 §3.3）。
- 数据库备份与站点备份**分开存放**（不同目录 / 不同存储桶，密钥与备份不同账号权限）；备份保留份数按需设置，清理过期备份。
- 若使用对象存储（腾讯云 COS / 阿里云 OSS 等）：开启服务端加密（SSE-KMS / SSE-S3）与版本控制 / 防删除策略；存储桶设为私有，禁止公共读；访问密钥最小权限（仅该桶写入 / 读取）。

### 3.3 备份加密与磁盘 / 快照

- 宝塔备份加密：面板备份任务支持设置备份加密密码（或对备份包再用 `gpg` / `openssl enc` 加密），密码与备份分开保管。
- 云服务器系统盘 / 数据盘：尽量开启云盘加密或使用 LUKS 等磁盘加密；避免把数据库备份、站点备份放在未加密的临时盘或公共目录。
- 快照：云主机快照同样包含数据库与站点文件，按敏感数据管理（快照权限最小化、定期清理旧快照）。
- 本地明文导出文件（`nest-ledger-backup-*.json`）包含全部 API Key 明文：仅在必要时导出，导出后立即离线加密保存或删除。

### 3.4 恢复演练步骤

1. 准备新站点目录 / 测试环境（不要直接在生产上覆盖）。
2. 从 Git 拉取代码（完整包含 `install/`）或解压 `nest-ledger-update.zip`（更新包不含 `config.php`、`install/`）。
3. 恢复数据库：`nest_ledger` 导入最新备份（备份若是加密包先解密）。
4. 单独写入 `config.php`（数据库连接信息；或走一次 `install/index.php` 安装向导，再按 §5.1 追加 `/install.token`、`/install.lock`、`install/` 的拒绝规则），**不要从备份包中找 `config.php`**。
5. 恢复服务器密钥：默认标准拓扑是保留 `config.php` 中原有的 `app_secret`（值必须与备份期间使用的密钥一致，否则 `api_key_enc` 无法解密）；若采用可选进阶，按 §2 配置同值的 `NEST_APP_SECRET` 或 `NEST_SECRET_FILE`。
6. 按 §5 配置 Nginx 拒绝访问规则与安全头，确认 `install/`、`install.token` 已删除，且历史入口 `api/setup.php` 不存在（`curl -sI https://<域名>/api/setup.php` 返回 404）。
7. 验证：登录成功；随机抽一条带 Key 的记录点显示密钥能看到明文；导出加密备份并解密验证；`audit_logs` 有新记录；`curl -I` 检查敏感路径 404。
8. 恢复演练记录到运维台账（日期、备份文件、校验结果），演练用的临时环境及时清理。

## 4. 数据库最小权限

### 4.1 账号与权限

应用只需要访问 `nest_ledger` 单库，日常运行使用最小权限账号（不写真实密码，示例中 `<强随机密码>` 自行替换）：

```sql
-- 仅允许本机连接（与下方 bind-address 配合）
CREATE USER 'nest_ledger'@'127.0.0.1' IDENTIFIED BY '<强随机密码>';
GRANT SELECT, INSERT, UPDATE, DELETE ON `nest_ledger`.* TO 'nest_ledger'@'127.0.0.1';
FLUSH PRIVILEGES;
```

核对权限（应仅见 `SELECT, INSERT, UPDATE, DELETE ON nest_ledger.*`）：

```sql
SHOW GRANTS FOR 'nest_ledger'@'127.0.0.1';
```

说明与注意事项：

- 不要授予 `ALL PRIVILEGES`、`FILE`、`GRANT OPTION`；`SUPER` / `PROCESS` / `SHOW DATABASES` 也不需要。
- **自动迁移与建表**：新建库由安装向导导入 `schema.sql` 建表，`nest_ensure_schema()` 在版本升级时可能执行 `CREATE TABLE IF NOT EXISTS`、`CREATE INDEX`、`ALTER TABLE`（补列 / 扩 `DECIMAL(14,4)`）。安装向导建表与后续升级都需要建表 / 变更权限，若账号被严格限制为仅 DML，上述语句会被拒绝，代码会记录 `error_log` 并继续运行，但新列不会自动补齐，可能导致升级后功能异常。建议：
  - 首次建站与版本升级期间，临时授予 `CREATE, INDEX, ALTER`（或使用管理账号执行一次升级），确认 `nest_ensure_schema` 完成后收回；
  - 日常运行只保留 `SELECT, INSERT, UPDATE, DELETE`。
- 应用不会创建普通文件到数据库服务器：无需 `FILE` 权限，且应关闭 `local_infile`。
- 定期检查数据库用户列表，删除无用账号与远程 `%` 主机授权。

### 4.2 MySQL 服务端加固

- `bind-address = 127.0.0.1`（或内网地址），不要对公网开放 3306；宝塔防火墙 / 云安全组仅放行必要端口（80 / 443）。
- `local_infile = 0`（禁用 `LOAD DATA LOCAL INFILE`）；确认 `SHOW VARIABLES LIKE 'local_infile';` 为 `OFF`。
- 开启慢查询 / 错误日志便于排查异常；定期更新 MySQL 小版本。
- 生产库不要与其它站点共用同一个数据库用户；数据库备份按 §3 隔离。

### 4.3 表用途速览

| 表 | 用途 | 敏感性 |
|---|---|---|
| `users` | 管理员账号、密码哈希（`password_hash`）、最近登录时间 | 高 |
| `records` | 订阅 / 中转站台账记录；`api_key_enc` 为 AES-256-GCM 密文，`api_key_mask` 为脱敏串；其余为业务字段（模型、计费、额度、充值、标签等） | 高（密文） |
| `app_state` | 键值状态：`view`、`theme`、`lastExportAt`、`session_epoch` 等 | 低–中 |
| `audit_logs` | 安全审计：`created_at`、`ip`、`event`、`detail`（不含密码 / 明文 Key / 口令 / 密文）；事件含 `login_ok`、`login_fail`、`logout`、`lockout`、`reauth_ok`、`reauth_fail`、`password_change`、`key_reveal`、`export_ok`、`export_fail`、`decrypt_fail`、`import` | 中（操作痕迹与 IP） |
| `login_attempts` | 登录 / 再验证 / 导出二次验证 / 备份解密 `decrypt`（仅失败）的失败与成功尝试（`ip`、`username`、`attempted_at`、`success`），用于双维度限流；`api/auth.php` 登录时以 `random_int(1, 20) === 1`（约 1/20）概率调用 `nest_login_cleanup()` 清理窗口 4 倍前的旧行，`api/backup.php` 导出与解密前仍每次清理；未触发清理不影响锁定统计（窗口查询条件会忽略过期行） | 中 |
| `probe_logs` | 中转站接通测试历史（状态码、延迟、协议、模型数、消息），每次检测追加；删除记录 / 覆盖导入时同步清理；`api/probe.php` 每次探活（POST）顺带删除 `tested_at` 早于 90 天前的日志（`NEST_PROBE_RETENTION_DAYS = 90`，失败只写日志、不影响探活） | 低–中 |

## 5. 部署检查

### 5.1 Nginx 站点配置

当前站点为宝塔 Nginx + PHP-FPM；在站点 `server` 块中确认包含以下拒绝规则（按需调整正则；修改后 `nginx -t && nginx -s reload`；宝塔面板「配置文件」保存时也会校验）。

**一份规则、安装向导阶段 + 装完后拒绝规则**：安装前用规则块（**不要**为 `/install/` 写任何 `location` 规则）；建完管理员、删除 `install/` 与 `install.token` 后，在规则块中追加三条拒绝规则（`location = /install.token` / `location = /install.lock` / `location ^~ /install/`）。不要维护两份会漂移的完整片段。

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

# 安装向导阶段不要为 /install/ 写任何 location 规则（精确匹配 = 会绕过 fastcgi_pass，
# 使 install/index.php 被当作静态文件下载；拒绝规则则会堵死向导）。
# 安装完成并删除 install/ 与 install.token 后，在此处追加下面三条（装完后拒绝规则），其余规则不变：
# location = /install.token { deny all; return 404; }
# location = /install.lock { deny all; return 404; }
# location ^~ /install/ { deny all; return 404; }

client_max_body_size 8m;
```

- **安装向导阶段（安装前）**：直接使用上面的规则块。**不要**为 `/install/` 写任何 `location = ...` 精确匹配或 `location ^~ /install/` 拒绝规则：精确匹配优先级最高，会短路 `location ~ \.php$` 的 `fastcgi_pass`，使 `install/index.php` 被当作静态文件下载（源码泄露）而不是交给 PHP-FPM 执行；写拒绝规则则初始化入口被堵死、新用户无法建站。不写这些规则时，由站点既有的 PHP 处理规则正常接管 `/install/`。
- **装完后拒绝规则（删除 `install/` 与 `install.token` 后）**：在规则块中**追加**（不是把放行改成拒绝——安装阶段本来就没有这些条），其余规则保持不变，执行 `nginx -t && nginx -s reload`：

  ```nginx
  location = /install.token { deny all; return 404; }
  location = /install.lock { deny all; return 404; }
  location ^~ /install/ { deny all; return 404; }
  ```

- **旧入口 `api/setup.php`**：该文件已于 I 轮删除，不再参与建站；历史部署请确认 `curl -sI https://<域名>/api/setup.php` 返回 404（若历史配置里已有 `location = /api/setup.php { deny all; return 404; }` 可保留，仅作兜底）。

- 验收（只读命令，线上由管理员执行）：

  ```bash
  # 敏感文件 / 目录应返回 404（.git 从 git clone 起就在站点根目录，点文件规则与扩展名规则都必须生效）
  curl -sI https://nest.example.com/.git/config | head -n 1
  curl -sI https://nest.example.com/schema.sql | head -n 1
  curl -sI https://nest.example.com/SECURITY.md | head -n 1
  # 装完删除 install/ 与 install.token 并追加拒绝规则后：install/ 应为 404（历史入口 api/setup.php 同样应为 404）
  curl -sI https://nest.example.com/install/ | head -n 1
  curl -sI https://nest.example.com/install.token | head -n 1
  curl -sI https://nest.example.com/api/setup.php | head -n 1
  # 自动续期验证目录应可访问（不应被点文件规则拦截；放一个测试文件应返回 200）
  curl -sI https://nest.example.com/.well-known/acme-challenge/
  ```

说明：

- `config.example.php` 是占位模板，不含真实凭据；仍建议拒绝 `.php` 备份 / 临时文件误放。`SECURITY.md`、`README.md`、`AGENTS.md` 等 `.md` 不在站点运行所需文件中，拒绝访问可减少信息暴露。
- **安装向导 `install/index.php`**：首次建站入口（自包含、不进更新包）。装完必须 `rm -rf /www/wwwroot/nest.example.com/install /www/wwwroot/nest.example.com/install.token`，再在上面规则块中追加三条拒绝规则并重载 Nginx；Nginx 的 404 规则只是删除文件之后的兜底，不能替代删除。安装前不要给 `/install/` 写精确匹配或拒绝规则（原因见上）。历史版本使用的 `api/setup.php`（原一次性建账号入口）已于 I 轮删除；历史部署请确认 `curl -sI https://<域名>/api/setup.php` 返回 404。
- `client_max_body_size 8m` 必须保留：安装向导提交与备份导入请求体可能超过 Nginx 默认的 1m，否则返回 413。
- `location ~ /\.` 必须保留：`git clone` 部署时 `.git` 就在站点根目录，不挡则 `/.git/config` 可被下载；扩展名规则同时拒绝 `.sql`（快照 / 备份脚本）、`.zip`、`.md`（文档）、`.bak` / `.orig` / `.log` / `.ini` 等非运行文件。
- `location ^~ /.well-known/acme-challenge/ { allow all; }` 必须用 `^~` 且写在 `location ~ /\.` 之前：正则 location 的匹配优先级高于普通前缀，顺序写反会让验证目录被点文件规则拦截，证书约 90 天后续期失败。
- 可选 `NEST_CONFIG`：把 `config.php` 放到站点根目录之外（例如 `/www/wwwroot/nest.example.com.config.php`，权限 600，属主 `www:www`），在 PHP-FPM 池配置 `env[NEST_CONFIG] = /www/wwwroot/nest.example.com.config.php`；`nest_config()` 读取顺序为 `NEST_CONFIG` → 站点根 `config.php` → 站点根上一级 `nest.config.php`。即使使用根外配置，仍建议保留 `location = /config.php` 拒绝规则。
- 文件权限建议：目录 755、文件 644（`www:www`），`config.php` 640 或 600；站点目录不要对 `www` 可写（上传 / 缓存目录除外），避免被 Web 进程篡改代码。

#### /calendar.ics 公开日历订阅重写（通知功能）

通知模块的公开只读日历端点直连地址为 `https://<站点>/api/calendar-ics.php?token=<ics_token>`（设置页「到期通知 → ICS 日历订阅」可复制；无需改 Nginx 即可使用）。若希望使用更短的 `https://<站点>/calendar.ics?token=<ics_token>`，在宝塔站点配置文件的 `server {}` 内追加一条精确匹配重写，然后执行 `nginx -t && nginx -s reload`：

```nginx
location = /calendar.ics { rewrite ^ /api/calendar-ics.php last; }
```

- 精确匹配 `=` 优先级高于正则与静态文件查找；`rewrite ... last` 内部重定向到 `/api/calendar-ics.php` 后会重新匹配站点既有的 PHP `location ~ \.php` 规则并交给 PHP-FPM 执行。
- 该 `location` 内不要另写 `add_header`，否则按 §6 的 `add_header` 继承规则会丢失 `server` 层安全头；PHP 端点自身已发送 `Cache-Control` / `nosniff` / `Referrer-Policy`。
- 若宝塔默认配置有全局 `try_files` 冲突或重写未生效，请核对 `location = /calendar.ics` 是否写在 `server {}` 内并重载 Nginx（该重写仅做内部转发，与上传 / 执行权限无关）。
- 本地 `php -S` 无 Nginx，不能验证 `/calendar.ics` 重写；线上配置后验证 `/calendar.ics?token=<有效 token>` 返回 `200 text/calendar`，无 token / 错 token 返回 404 且无响应体。

### 5.2 反向代理与客户端 IP

- `trust_proxy` 默认 `false`：始终取 `REMOTE_ADDR`，忽略客户端可伪造的 `X-Forwarded-For`。**除非站点位于你控制的一层可信反向代理之后，否则保持 `false`。**
- 若确需启用 `trust_proxy => true`（例如前置 Nginx / CDN 回源且由该代理覆写头）：代理必须使用

  ```nginx
  proxy_set_header X-Forwarded-For $remote_addr;
  ```

  **不要**使用 `$proxy_add_x_forwarded_for`（会拼接客户端传入值，导致限流 IP 可伪造）。启用后应用取 `X-Forwarded-For` **最右非空项**，非法值回退 `REMOTE_ADDR`。同时确认 HTTPS 判定（`X-Forwarded-Proto` 或直连 TLS）正确，保证会话 Cookie 带 `Secure`。
- 仅单层可信代理；多层代理需在边缘层清洗并明确最右项为可信代理追加值。

### 5.3 出站与运行配置

- `allow_private_fetch` 生产环境必须 `false`（仅本地调试假中转站时临时 `true`）。
- `session_idle` 建议保持 7200（2 小时）；`reauth_window` 保持 600；登录限流阈值按需调整但不要放大到失去防护意义。
- PHP：`display_errors=Off`、`log_errors=On`（`api/bootstrap.php` 已强制 `display_errors=0` 并接管错误日志前缀 `[nest]`）；生产关闭 `phpinfo` 与不必要扩展。
- 确保 `open_basedir` 若启用，包含 `NEST_SECRET_FILE` 与根外 `config.php` 路径。
- 定期更新 PHP / MySQL / Nginx 安全补丁；删除不再使用的旧更新包与备份。

### 5.4 部署后验证命令

```bash
# 1) 敏感文件必须 404（或 403）
curl -sI https://nest.example.com/config.php | head -n 1
curl -sI https://nest.example.com/install/ | head -n 1
curl -sI https://nest.example.com/install.token | head -n 1
curl -sI https://nest.example.com/api/setup.php | head -n 1
curl -sI https://nest.example.com/schema.sql | head -n 1

# 2) 响应头检查（应见 nosniff / X-Frame-Options / Referrer-Policy / HSTS；CSP 见 §6）
curl -sI https://nest.example.com/ | sed -n '1,25p'

# 3) 未登录访问接口应 401 JSON；backup.php 的 GET 应 405（先于鉴权）
curl -s -o /dev/null -w '%{http_code}\n' https://nest.example.com/api/records.php
curl -s https://nest.example.com/api/records.php
curl -s -i https://nest.example.com/api/backup.php | sed -n '1,20p'

# 4) 会话状态（未登录时 authenticated=false，并下发 CSRF）
curl -s https://nest.example.com/api/auth.php?action=session

# 5) 日志检查：不应出现 no_secret / secret file permission too open
grep -E "no_secret|secret file permission too open|php notice" /www/wwwlogs/nest.example.com.error.log 2>/dev/null | tail -n 20
```

> 服务器密钥生效的最终验证以浏览器为主：按 §2.4 第 3 步显示旧 Key 明文、保存一条新 Key 并检查错误日志无 `no_secret`。不要在命令行参数中直接写密钥（会进入 shell 历史 / 进程列表）；命令行如需验证，先 `export NEST_APP_SECRET=...` 或 `export NEST_SECRET_FILE=...` 再执行 PHP 脚本。

### 5.5 日志与监控

- 确认 PHP / Nginx 错误日志正常运行轮转，不包含密钥 / 密码（应用自身不写密钥到日志）。
- `audit_logs` 写入失败只记日志、不影响业务；部署后可查询最近审计确认写入正常（§7）。
- 保留策略（当前实现）：
  - `login_attempts`：登录接口按约 1/20 概率清理窗口 4 倍前的旧记录（`nest_login_cleanup()`），导出接口前每次清理；过期行不影响限流判定。
  - `probe_logs`：每次接通测试探活（POST `api/probe.php`）清理 90 天前历史（`NEST_PROBE_RETENTION_DAYS = 90`）；删除记录 / 覆盖导入时按记录 / 全量清理。
  - `audit_logs`：保留 90 天（`NEST_AUDIT_RETENTION_DAYS = 90`，同 `probe_logs` 口径）；`nest_audit()` 写入后按约 1/20 概率（`NEST_AUDIT_CLEANUP_PROBABILITY = 20`，同 `login_attempts` 清理概率口径）触发 `nest_audit_cleanup()`，只删除 `created_at` 早于 90 天前的行（近 90 天绝不误删）；清理失败只写 `error_log`、不影响审计写入与业务。
- 清理失败（数据库异常等）只写 `error_log`，不影响业务请求；如发现表体积异常增长，先检查定时任务与错误日志。
- **异常事件告警（ROADMAP §1.2）**：`nest_audit()` 写入后对白名单异常事件经现有通知渠道（通知设置中已开启的 `scmax` Server酱 Max 与 `mail` SMTP）即时推送纯文本告警——`lockout`（每次，按 detail 冷却 600s）、批量 `login_fail`（`NEST_AUDIT_ALERT_LOGIN_FAIL_WINDOW = 600` 秒内累计 ≥ `NEST_AUDIT_ALERT_LOGIN_FAIL_COUNT = 8` 次，全局冷却 1800s）、`export_ok` / `export_fail`（各自冷却 60s）、`key_reveal`（按记录 id 冷却 300s）。冷却状态存 `app_state` 键 `audit.alert.state`（尝试即记 `at`，条目保留 7 天）；发送结果写审计 `audit_alert_sent` / `audit_alert_fail`（detail `event=<事件>;ch=scmax|mail`）。告警文本仅含事件名、非敏感 detail、来源 IP 与时间，不含密码 / 导出密码 / API Key / SendKey / SMTP 密码；告警异常只记日志与审计、不阻断业务请求；未开启任何推送渠道时不发送也不写状态。

### 5.6 公开日历订阅端点安全说明（ICS）

- 入口：`api/calendar-ics.php`（以及按 §5.1 将 `/calendar.ics` 精确重写至此）；公开只读、仅 `GET`，非 GET 返回 `405` 空 body。
- 不启动会话、不要求登录与 CSRF，成功与失败响应均不带 `Set-Cookie`；只读数据库生成 ICS，不写 `records` / `notify_dedupe` / `notify_logs` / `audit_logs`（避免日历客户端定时拉取刷日志）。
- 三态失败（无 token、空 token、错误 token，以及 `?token[]=` 数组型参数）统一返回 `404` + 0 字节空 body + `Cache-Control: no-store, max-age=0`，不区分失败原因、不暴露端点存在性；`token` 先做 `is_string` 检查，数组参数不会触发 500。
- token 为 `bin2hex(random_bytes(32))` 的 64 位 hex（≥32 位随机），ICS 与 Web 触发 `trigger_token` 分开存储、分开重置；设置页「重置链接」后旧订阅链接立即 404。
- 成功响应头：`Content-Type: text/calendar; charset=utf-8`、`Content-Disposition: inline; filename="nest-ledger.ics"`、`Cache-Control: no-store, max-age=0`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`。
- 内容最小化：仅输出未过期合格订阅的订阅名、到期日与通用提醒文本（`SUMMARY` / `DESCRIPTION` / `VALARM`），不含 API Key、SendKey、SMTP 密码、token、金额、余额数值细节与账号名；事件 `UID` 为 `{recordId}@nest-ledger`（不含到期日，改期只改 `DTSTART` / `DTEND` 不新增事件，`DTSTAMP` 由记录 `created_at` 固定）。
- 泄露应对：任何拿到完整订阅链接的人都能看到订阅名与到期日，不要外发；怀疑链接泄露时登录「设置 → 到期通知 → ICS 日历订阅 → 重置链接」立即作废旧链接，再在日历 App 中更换为新链接。

### 5.7 到期通知发送与触发端点安全（N3）

- **Server酱 Max 出站（`nest_notify_send_scmax`）**：仅支持 `scx-<uid>-<24位>` 的 Max SendKey；目标域名固定为 `https://{uid}.max.ft07.com/v1/send`，`uid` 由 `^scx-(\d+)-` 正则捕获（纯数字），不接受任意 URL。SendKey 只放 `Authorization: Bearer` 头，请求体固定 `{title, desp, short, tags}` 四键、不含 `key`；`title` 客户端截到 ≤100 字、`desp` ≤32768 字节（UTF-8 安全截断）、`short` ≤200 字。HTTP 200 且响应顶层同时含非空 `pushid` 与 `message_id` 才算受理成功；不认 `data` 子层或 SDK 层的 `code:0`。错误响应不保证 JSON、可为空 body，判定以 HTTP 状态码为主分支；`401 / 403 / 429` 返回 `stopChannel=true` 熔断该渠道本轮且不 `sleep` 重试，429 只解析 `Retry-After` 的多位数字写进固定摘要；`message` 绝不拼接上游原始响应体。curl 禁跟随跳转（`CURLOPT_FOLLOWLOCATION=false`）、`CURLOPT_SSL_VERIFYPEER=true`、`CURLOPT_SSL_VERIFYHOST=2`、连接 5s / 总 10s 超时；响应体最多读 64KB、响应头最多 16KB，超限立即中止并返回固定文案。测试缝 `notify_scmax_base` 只从服务器 `config.php` 读取（不读任何请求参数），只在格式白名单（`http(s)://host[:port][/v1/send]`、无 `@`/多余路径/查询/片段、端口 1–65535）通过时生效，生产不配置。
- **SMTP 出站（`nest_notify_send_smtp`）**：零依赖 `stream_socket_client`，`ssl` / `starttls` / `none` 三种模式；`ssl` 与 `starttls` 的流上下文强制 `verify_peer=true`、`verify_peer_name=true`、`peer_name=host`、`SNI_enabled=true`，`STARTTLS` 后 `stream_socket_enable_crypto(..., STREAM_CRYPTO_METHOD_TLS_CLIENT)` 必须严格返回 `true`，证书校验失败一律固定 `SMTP TLS 证书校验失败或加密握手失败` 且 `status=0`。连接与读超时 10 秒；发件人 / 收件人 / 用户名先去 `\r` `\n` 防头注入；可选 `AUTH LOGIN`。SMTP 密码只存在于内存与 `base64_encode` 认证参数，任何失败只返回固定中文模板（`status` 为三位响应码或 0），绝不拼接密码、base64 凭据、上游响应文本或连接 `errstr`。
- **密钥与日志脱敏**：`notify_logs.message` 写入前经 `nest_notify_redact` 替换 SendKey、SMTP 密码及其 base64 为 `***`、压平换行并截断到 280 字；日志只保留最近 50 条（`nest_notify_log_write` 插入后裁剪）。`notify_dedupe` 只在发送成功后写入四元组；`test` 与失败发送不写去重。SendKey / SMTP 密码 / base64 凭据 / 两枚 token / 上游原始错误文本均不写入 `notify_logs`、`audit_logs`、`error_log` 或任何接口响应；导出（明文与 `.nestbak`）仍只含 `records`，不含通知配置与密钥。
- **Runner（`nest_notify_run`）**：`notify_locks` 以 `name='run'` 主键抢锁，`owner` 为随机 32 hex；只清理 `locked_at` 超过 30 分钟的陈旧锁，释放 SQL 必须带 `name` 与自己的 `owner`（抢锁失败时绝不删他人锁）；`sendTime` 按 `settings.tz` 的本地时刻比较，未到时刻或渠道全关时不请求任何上游、不写日志；`--dry-run` 只读候选、不写去重 / 日志；单渠道出现 `stopChannel` 时剩余候选不再请求（只计 `skipped`），继续下一渠道。时间校验用 `DateTimeImmutable::createFromFormat('!Y-m-d H:i', ...)` 并回比格式化结果，拒绝 `25:00`、`2026-02-30` 等非法值。
- **公开触发端点 `api/notify.php`（Web 分支）**：不启动会话、不要求登录与 CSRF，成功与失败均无 `Set-Cookie`；只允许 GET/POST（其它方法 `405` 空 body）；`?token=` 用独立 `trigger` token（与 ICS token 分开存储、分开重置），先 `is_string` 检查防数组参数，`hash_equals` 校验失败一律 `404` + 0 字节空 body + `Cache-Control: no-store, max-age=0` + `nosniff` + `Referrer-Policy: no-referrer`，不调用 `nest_fail` 暴露结构；命中后忽略 URL 上的任何 `now` / `dryRun` 参数，固定按服务器当前时间正式执行；响应只含 `ok / ranAt / now / sent / failed / skipped / locked / dryRun` 八个顶层键，不含订阅名、密钥、token、锁 owner。异常只写异常类名到 `error_log`，响应固定 `通知执行暂时失败`（500）。
- **`test` / `logs` 接口（`api/notify-settings.php`）**：均要求登录态（未登录 401）；POST 全局先校验 CSRF（无/错 403）；GET 调 `test` 返回 405。`test` 每次发送前查最近一条同渠道 `kind='test'` 日志，5 秒内重复调用返回 429 且不发请求、不写日志；只使用数据库已保存配置（忽略请求 body 夹带的密钥草稿），不要求渠道开关已开启；失败返回 502 且只带 sender 的固定脱敏摘要，不记审计、不写去重。`logs` 最多返回最近 20 条日志字段。
- **调度与链接配置建议**：主路为服务器计划任务执行 CLI（宝塔「计划任务 → Shell 脚本」，步骤见设置页「自动触发方式」卡）；Web 触发链接仅作备用兜底，不通过打开页面触发。推送正文「直达链接」优先取 `config.php` 的 `site_url`（非密钥、不影响加密配置；示例 `https://nest.example.com`，子目录部署如 `https://example.com/nest`，可带或不带末尾斜杠），未配置时 Web 触发回退当前请求域名与子目录（`SCRIPT_NAME`），纯 CLI（计划任务）无请求上下文时不附「直达链接」行（绝不输出相对路径 `index.html#/ledger`）。`site_url` 只接受 `http(s)://host[:port][/subpath]` 白名单格式（允许子目录前缀与末尾斜杠，拒绝查询串、片段、用户信息与 `.`/`..` 路径段），不拼接未校验输入。**新装与存量补填**：新装由安装向导第 3 步按当前访问地址自动写入并带出子目录默认值（占位示例 `https://nest.example.com`，不写死真实域名）；存量站点升级到 V0.46 后若 `config.php` 缺少 `site_url`，请手工在 `config.php` 增加 `'site_url' => 'https://你的域名[/子目录]',`（尾斜杠可有可无、非密钥、不影响加密配置；**不得更换 `app_secret`**），不补填时计划任务 CLI 通知将省略「直达链接」行。

### 5.8 到期通知 CLI 密钥读取与锁释放安全（N4）

- **CLI 与 PHP-FPM 的密钥读取（默认 config.php）**：默认标准拓扑下密钥保存在 `config.php` 的 `app_secret`，PHP CLI 直接读取 `config.php` 即可，宝塔计划任务**默认无需 `export`**（脚本为 `<PHP_BINDIR>/php <站点根>/api/notify.php`；PHP 路径取 `PHP_BINDIR . '/php'`，不要使用 PHP-FPM 下的 `PHP_BINARY`）。宝塔计划任务执行 PHP CLI 不继承 PHP-FPM 池 `env[]`，非登录 shell 也不加载 profile；仅在采用可选进阶（根外密钥文件 / FPM 环境变量）时才需要在计划任务脚本中显式注入 `NEST_SECRET_FILE` 或 `NEST_APP_SECRET`，否则 `nest_app_secret_or_null()` 返回 `unconfigured`。
- **计划任务可选进阶做法**：若已把密钥迁到根外密钥文件（在站点根目录之外放置仅属主可读的文件，权限 `600`、属主与计划任务执行用户一致，内容为至少 32 位随机串、与 `config.php` 加密密钥完全一致），在计划任务命令前增加一行 `export NEST_SECRET_FILE=/根外路径/nest-secret.key`（或设置同值的 `NEST_APP_SECRET`）——这就是完成页「进阶版」脚本。不要把密钥明文写进命令行参数、计划任务备注或任何仓库文件；不得更换 `app_secret` 现值（否则既有 `notify.secrets` / API Key 密文都无法解密）。
- **非退出式安全解密（runner 专用）**：`nest_notify_decrypt_secret_safe` / `nest_notify_get_secrets_safe` 使用与 `nest_encrypt` 相同的 AES-256-GCM 参数与 `sha256(app_secret)` 密钥派生，但绝不调用会 `exit` 的 `nest_app_secret()` / `nest_decrypt()`。缺密钥 / 文件不可读 / 过短抛 `RuntimeException("app_secret_unavailable:<reason>")`，密文格式异常或 GCM 认证失败（密钥不匹配 / 密文损坏）抛 `RuntimeException("app_secret_mismatch")`；任何失败都不会拿空 key 去请求上游、不写发送日志与去重表。原 `nest_notify_get_secrets` 仅供 Web 设置页 / 测试按钮在 FPM 内使用，保持既有契约不变。
- **锁释放双保险（不泄锁）**：`nest_notify_run` 将 `$linkUrl`（依赖 `nest_config()`）移到抢锁前计算，锁临界区内不出现任何会 `exit` 的路径；异常经 PHP 保证执行 `finally` 按 `name = 'run' AND owner = 自己` 删除锁；同时 `register_shutdown_function` 以引用捕获 `$lockGuard`（`finally` 正常释放成功后置 `held=false`），若未来代码或异常路径绕过 `finally` 触发 `exit`，进程退出前仍会按 `owner` 删除本进程的锁，绝不会误删后来者。`api/notify.php` CLI 分支对上述两类 `RuntimeException` 向 STDERR 输出固定中文原因（含原因码与配置建议，不含密钥字节）并以 `exit(1)` 退出，不再输出裸 `no_secret` JSON（旧行为退出码 0 且 `exit` 跳过 `finally` 造成永久锁残留，导致后续运行 `locked=1 selected=0`）。
- **既有契约不变**：Web 触发端点仍只返回 8 个顶层键的计数 JSON，异常固定 500 `通知执行暂时失败`（此时锁已在 runner `finally` 中释放）；`api/bootstrap.php` 的 `nest_app_secret()` / `nest_decrypt()` 失败 `nest_fail(..., 500, ['code' => 'no_secret'])` 退出契约（Phase 1 T4）与 `nest_notify_get_secrets` 行为均不改动。

### 5.9 热更新与更新源安全（H 轮，随下一发布版本提供）

热更新功能由 `api/update-core.php`（纯函数库）与薄入口 `api/update.php` 实现，前端模块为 `assets/js/update-center.js`（设置页卡片 `#updateCenterZone` + 登录后全局公告横幅 `#updateAnnounceBar`），离线签名工具为仓库内 `tools/sign-update.mjs`（**不进更新包**）。安全红线如下：

1. **签名信任根（Ed25519）**：服务端用 PHP `sodium` 扩展的 `sodium_crypto_sign_verify_detached` 验签（先 `function_exists` 守卫，缺 sodium 只禁用热更新检查与覆盖、不影响台账其它功能，接口返回 503 `sodium_missing`）。64 位 hex 原始公钥内嵌于 `api/update-core.php` 常量 `NEST_UPD_PUBLIC_KEY_HEX`；**私钥由维护者在仓库外离线保管，绝不进代码、仓库、服务器、zip、数据库、备份或日志**（安装后服务器上也没有私钥）。签名消息格式为 `NEST-UPDATE-V1` 域分隔行 + 固定 8 键序的 `键:UTF-8字节长:值` 长度前缀串（含 `delete_hash` 与公告子串规范化 `announcement_canon`），**签名覆盖版本、channel、包地址、sha256、size、删除清单与公告全部字段**（只签 sha256 无法防止篡改公告文案或诱导改地址）。`version` 限 `V主.次`，`delete` 必须按字符串字典序排序，且 `apply` 前置 `prepare` 只放行严格更高版本（拒绝同版本覆盖与降级重放）。
2. **更新源白名单与服务端代抓**：CSP 的 `connect-src 'self'` **保持不变**，浏览器只请求同源 `api/update.php`，绝不跨域直拉更新源。清单与 zip 下载全部经 `nest_http_get()`（逐跳公网地址 SSRF 校验、TLS 校验、手动重定向最多 3 跳），默认仅允许 `https`（仅本地调试 `allow_private_fetch=true` 时允许 `http`），拒绝 URL 中的 userinfo。更新源只取 `config.php` 可选数组键 `update_manifest_urls`（非空数组覆盖；若配置但不是数组或含任一非法 URL → 400 `update_source_invalid`，不静默回退）或代码内置常量 `NEST_UPD_BUILTIN_MANIFEST_URLS`（内置双源 `['https://cdn.jsdelivr.net/gh/sl818/Nest-api-releases@main/update.json', 'https://raw.githubusercontent.com/sl818/Nest-api/main/update.json']`，jsDelivr 在前、GitHub raw 在后按序回退，任一拉取且验签成功即用；亦可用 `update_manifest_urls` 非空数组覆盖）；**绝不接受前端 POST 传任意更新 URL**。包地址默认同样须 `https` 且经 SSRF 校验。包主地址 `package_url` 采用版本 tag 固定的 jsDelivr 地址（`https://cdn.jsdelivr.net/gh/sl818/Nest-api-releases@<tag>/packages/<版本>/nest-ledger-update.zip`，不可变内容永久 CDN 缓存、无需 purge）；仅当已验签 `package_url` 严格匹配该 jsDelivr 模板且 tag 与包版本一致时，按序追加同仓 GitHub raw 同 tag 路径与 GitHub Release 附件两个候选（非模板自定义包地址只请求主地址自身，绝不擅自推导外网地址），每候选连接超时 5s、传输超时 45s，逐个核对 `size` 与签名 `sha256`（错哈希丢弃并换下一候选，全失败区分 `package_fetch_failed` 与 `bad_hash`），拿到匹配字节后才进入 zip 门卫与暂存。由于 `nest_http_get` 跨跳重定向会携带原请求头，更新源请求只带 `Accept` 头、**不携带任何 PAT / 私钥 / 密码凭据**。信任根始终是内嵌公钥，镜像源被入侵也无法伪造有效更新；但若使用公开可读托管地址分发更新包，知道 URL 的人可下载包内 PHP 源码（签名保证完整性、不保证源码保密性），部署前需知情选择。
3. **ZIP Central Directory 门卫与路径白名单**：`prepare` 先核对包 `size` 与整包 `sha256`（不符返回 422 `bad_hash`，不落地暂存），再用**纯 PHP Central Directory 解析门卫**校验原始字节（EOCD 注释长度精确落尾、`cdOff+cdSize` 严格紧邻 EOCD、拒 Zip64 与多盘分卷、仅 STORED/DEFLATE、拒符号链接与目录项、拒反斜杠/NUL/非 ASCII/盘符/前导斜杠/`..`/空段/任何 `.` 开头隐藏段如 `.user.ini`、拒重复条目、单文件与总解压字节上限防 zip bomb、包内必须含 `index.html`）。**严禁 `extractTo` 整体解压**；门卫通过后按干净清单逐文件用 `ZipArchive->getFromName`（优先）或 `phar://` 单文件读取（兜底，供未装 `zip` 扩展的 PHP 使用），核对解压字节数后写同目录临时文件 + `chmod 0644` + `rename` 入暂存。覆盖白名单仅限：`index.html`、`schema.sql`、单层 `api/*.php`（**显式拒绝已删除的 `api/setup.php`**）、`assets/css/**.css`、`assets/js/**.js`、`assets/img/**.(webp|png|jpg|jpeg|svg|ico)`；硬排除（含小写化防 NTFS 大小写绕过）`config.php`、`nest.config.php`、`config.example.php`、一切 `install*`（`install/`、`install.lock`、`install.token`）、`data/`、`tests/`、`tools/`。父目录或目标存在符号链接、目标是目录等非普通文件一律预检拒绝；`realpath` 校验已存在祖先必须在站点根内。
4. **`delete` 删除清单约束**：仅允许单层 `api/*.php` 与 `assets/css`、`assets/js` 白名单 `.css`/`.js` 文件，且**禁删四个核心文件**（`api/bootstrap.php`、`api/auth.php`、`api/update.php`、`api/update-core.php`）；`delete` 必须字典序排序，且不得与包内文件路径重叠（重叠拒包）。删除只针对已存在普通文件做 `unlink`，从不删除目录。
5. **鉴权、方法、新鲜会话与互斥锁**：`update.php` 入口 `nest_start_session()` → `nest_require_auth()`（未登录 401）→ 非 GET/POST 405 → POST 先 `nest_require_csrf()`（403 `bad_csrf`）→ 前置写动作方法矩阵（`check`/`dismiss`/`prepare`/`apply`/`rollback` 非 POST 一律 405，`popup_dismiss` 同样仅 POST、非 POST 405）。`prepare` 要求登录 + CSRF（不要求新鲜会话）；`apply` 与 `rollback` 额外要求 `nest_require_fresh_auth()`（默认 600s 窗口，过期 403 `reauth_required`，前端弹再验证输密码成功后自动重试一次，用户取消静默不报错）。三个写站点动作全程在 `data/update/run.lock` 的 `flock(LOCK_EX | LOCK_NB)` 非阻塞互斥锁内执行（占用返回 409 `lock_busy`），**锁文件绝不 unlink**，且必须在 `finally` 释放锁之后才写审计与输出 JSON。`Docker` 部署模式（环境变量 `NEST_DEPLOY_MODE=docker` 或容器内标记文件判定）在 `prepare`/`apply`/`rollback` 上一律**硬拒 403 `docker_update_disabled`**（置于新鲜会话检查之前），服务端不允许容器内覆盖。
6. **两阶段状态机、松散备份与回滚边界**：
   - `prepare` 实时拉取并验签最新清单后下载包、暂存到 `data/update/stage-<12hex>/`、把将被覆盖和将被 `delete` 的原普通文件松散复制到 `data/update/backup-<12hex>/`（逐文件核对 sha256；**备份绝不包含 `config.php` 或任何配置/密钥文件**），采集健康基线后**最后才原子写** `data/update/state.json`（`chmod 0640`、仅存 12hex id 与哈希/布尔，不含密钥明文与绝对路径）；任一步失败清理本次临时产物，站点业务文件 0 改动。临时下载 zip 验证后删除。
   - `apply` **纯本地不发外网请求**（避免 PHP-FPM `max_execution_time` 网络超时半途死）：先验 `state.json` 状态为 `prepared` 与当前版本等于 `from_version`、验全部备份 sha256、验暂存全量 sha256 与目标 `before_sha` 未变；再按 `assets/` → `api/` → 其它（如 `schema.sql`）→ `delete` → **`index.html` 最后落盘**顺序原子替换（防新 `?v=` 先于静态资源暴露）并做 `opcache_invalidate`；随后执行内部健康检查：`config` 候选文件实时 sha256 指纹不变、`app_secret` 哈希指纹不变（只用不终止请求的 `nest_app_secret_or_null()` 取密钥做内存指纹，并用原生 AES-256-GCM 解密探针核对 `records.api_key_enc` 抽样密文可解且明文哈希一致）、DB 可查询、`install.lock`/`install/`/`install.token` 三项存在性与覆盖前严格一致且**不触发 `install_residue` 拒登录组合**、`index.html` 含 `<html` 与全部预期文件 sha256 一致。任一失败**立即当场自动回滚**并再次核哈希，回滚成功标记 `rolled_back` 并返回 500 `health_failed`（审计写 `update_auto_rollback`）；自动回滚未完全核对通过时保留备份与状态，可用 `rollback` 重试。`apply` 成功后清理暂存目录、保留备份（最近 2 份）。
   - `rollback` **先全量校验所有备份 sha256 再动手**（备份缺失或损坏直接 500 `backup_corrupt`，站点 0 文件改动），再原子恢复原文件、删除本次新增文件并核对全部哈希；幂等可重复执行直到成功，成功后保留备份供核对（下次 `prepare` 按最近 2 份规则清理）。成功覆盖与回滚后前端自动刷新页面加载新版本。
7. **`data/update/` 必须受 Web 404 保护**：暂存与松散备份位于站点内 `data/update/`（与站点同文件系统以保证 `rename` 原子替换，并避开 `open_basedir`），依赖既有 Nginx `location ^~ /data/ { deny all; return 404; }`（Docker Nginx 同样内置该规则）防止公网直读。上线热更新前必须用 `curl -sI https://你的域名/data/` 与 `curl -sI https://你的域名/data/update/state.json` 实测确认返回 `404`（不能用 200/403/301 代替）；`/config.php` 拒绝规则 `location = /config.php { deny all; return 404; }` 与既有 `*.zip`/`*.md`/`*.sql` 404 必须继续生效。同时确认 PHP-FPM 运行用户对站点内待更新文件与目录具备写权限（若宝塔文件全为 `root:root` 0644 不可写，覆盖会按预检拒绝并报权限不足，不会半途硬写）；遇到属主为 `root` 时先在宝塔终端执行 `chown -R www:www <站点目录>` 再重试热更新，`.user.ini` 报错可忽略（通常设置了防篡改属性，不参与热更新写入）。
8. **数据库 DDL 与密钥边界**：回滚只回滚代码文件、不回滚数据库 DDL。要求所有经热更新发布的版本，其 `nest_ensure_schema()` 结构变更必须**向后兼容**（只增可空列或新表，不回退性改列/删列，旧代码在新结构上仍可运行）；H 轮本身**零 DDL 变更**（公告关闭状态写既有 `app_state` 表键 `upd.ann.dismiss`，值为最近 50 个已关闭公告 id 与关闭时间戳的 JSON 映射，同 id 不再展示、改公告内容须换 id，`expires_at` 过期不显、未登录不显示；V0.49 起登录后更新弹窗的服务端关闭记忆单独写既有 `app_state` 表键 `upd.popup.dismiss`，值为 JSON `{version, annId, ts, v:2}`（`v=2` 为格式标记，无 `v` 的旧格式由 V0.51 及之前「稍后再说」写入，读取时一律忽略）：`version` 只记已升版本（`apply` 成功后服务端自动写入）、`annId` 只记已读公告（`dismiss` 关闭公告后服务端自动写入），均经版本 `V主.次` 与公告 id 格式白名单校验，与 `upd.ann.dismiss` 独立；弹窗「稍后再说」/ 关闭按钮 / ESC / 遮罩只收起本次、不写服务端关闭记忆，只要还有未升的新版或未过期公告，每次刷新页面和重新登录都会再次弹出；升完新版（或回滚后最新版本等于已升版本）或公告过期 / 已读后不再弹；`POST {action:'popup_dismiss'}` 仅作手动记录入口保留（前端不调用），弹窗内容全部以 `textContent` 渲染且不写 `localStorage`/`sessionStorage`）。`app_secret` 绝不更换；公告与清单拉取失败对页面静默不影响正常使用（缓存清单读出时会重验签名，缓存被本地篡改不采信）。
9. **首版自举与安装文件隔离**：热更新只使用**更新包**（`nest-ledger-update.zip` 口径，不含 `install/`），不会把 `install/` 或 `install.token` 带回已安装站点（否则会触发 `install_residue` 403 拒登录）；旧 `api/setup.php` 已删除返回 404，白名单亦拒绝写入。更新包与全新安装包由发布工具推入分发仓 `sl818/Nest-api-releases` 的孤儿版本 tag（`packages/<版本>/` 目录），客户端经 jsDelivr 版本 tag URL 下载；全新安装包国内 jsDelivr 下载入口形如 `https://cdn.jsdelivr.net/gh/sl818/Nest-api-releases@<tag>/packages/<版本>/nest-ledger-full.zip`，网页下载页统一为 `https://github.com/sl818/Nest-api-releases/releases`。热更新代码随首个包含它的版本发布，**存量旧版本升级该首个版本仍需手工上传更新包覆盖（带 `assets/`、不碰 `config.php`）**，从下一版本起才可在「设置 → 更新与公告」使用在线准备/覆盖。对内置源只有 GitHub raw 的存量 V0.47 版本，若服务器 raw 连接重置，可临时在 `config.php` 配 `'update_manifest_urls' => ['https://cdn.jsdelivr.net/gh/sl818/Nest-api-releases@main/update.json'],`（或手工用 jsDelivr 更新包覆盖）升级一次，升级带双源内置的版本后删除该键或改为 `[]` 即回退内置双源；该临时配置不得改动 `app_secret` 或权限。发布侧清单新鲜度由维护者脚本在推完清单后调用 `purge.jsdelivr.net` 并轮询 CDN 返回内容（版本号、SHA256 与生产验签全部通过）确认；服务器端与前端均不调用 purge 接口。审计事件包括 `update_check`、`update_prepare`、`update_apply`、`update_rollback`、`update_auto_rollback`、`announcement_dismiss`、`update_popup_dismiss`，detail 仅记录受控错误码与版本号/公告 id，不含密码、`app_secret`、明文 API Key 或服务器绝对路径。
## 6. 响应头与 CSP

### 6.1 基础安全头

应用 JSON 接口的响应头由 `api/bootstrap.php` 的 `nest_security_headers()` 统一发送（所有 `nest_json()` / `nest_fail()` 响应均带）：

- `Content-Type: application/json; charset=utf-8`
- `Cache-Control: no-store, no-cache, must-revalidate`
- `Pragma: no-cache`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: no-referrer`

静态页面（`index.html`）、静态资源（`assets/`）以及 `api/` 之外的响应不经过 PHP，需在 Nginx 站点配置的 `server {}` 块统一添加安全头与 CSP。**`api/` 目录不要重复加 CSP**（沿用 PHP 已发送的头即可；安全头同名重复不影响功能，但应避免在 Nginx 对 `api/` 再叠加一份策略造成排查困难）。

可直接粘贴的 Nginx 片段（宝塔站点配置 `server {}` 内；先以 `Content-Security-Policy-Report-Only` 观察，确认无误后再去掉 `-Report-Only`）：

```nginx
# ===== 安全响应头（先观察，确认无误后再去掉 -Report-Only）=====
add_header Content-Security-Policy-Report-Only "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "no-referrer" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
server_tokens off;
```

注意：

- **HSTS**：仅在确认主域及所有子域已全量 HTTPS 后开启 `includeSubDomains`；如不确定先不带 `includeSubDomains`，否则子域会被浏览器强制 HTTPS 导致不可用。首次不建议加 `preload`。
- **Nginx `add_header` 继承规则**：若某个 `location` 块内自己写了任意 `add_header`（PHP location、静态资源 location、缓存 location 等），该层级**不再继承** `server` 层的全部 `add_header`，会导致该 location 的响应缺少 CSP / nosniff / X-Frame-Options 等。处理方式二选一：①在 `server` 层统一管理，清理各 `location` 内不必要的 `add_header`；②若某 `location` 必须保留自己的 `add_header`，则把上面这组头在该 `location` 内重复写一遍（或用 `include` 引入同一片段文件）。宝塔默认站点通常自带 `location ~ .*\.(js|css)?$` 等带 `expires` 的块（不是 `add_header` 时不受影响），改完用下方 `curl -sI` 分别核对 `/`、`/assets/css/01-base.css`、`/api/auth.php?action=session` 三处响应头。
- 应用层与 Nginx 重复发送同名头不影响功能，但上线前用 `curl -sI` 核对最终值（`X-Frame-Options`、`Referrer-Policy` 等应只出现一份期望值）。

### 6.2 CSP 策略

`index.html` 原先唯一的内联脚本（首屏主题防闪 IIFE）已在 **T5** 外置为 `assets/js/00-theme-boot.js`，并在 `<head>` 原位置以同步脚本引用（位于所有 CSS `<link>` 之前、无 `defer`/`async`），因此 `script-src 'self'` 可直接生效，且不存在内联可执行脚本与内联 `on*=` 事件属性。网页内联事件处理器必须统一写 `addEventListener` / 事件委托（例如 `favicon.js` 在 `document` 捕获监听 `error` 处理图片失败回退），因为 `script-src 'self'` 下内联 `on*=` 会被浏览器拦截（Report-Only 下也会持续产生违规报告）。策略各指令含义：

| 指令 | 取值 | 说明 |
|---|---|---|
| `default-src` | `'self'` | 兜底仅允许同源 |
| `script-src` | `'self'` | 全部为外部经典脚本；`00-theme-boot.js` 外置后不再需要 `'unsafe-inline'` |
| `style-src` | `'self' 'unsafe-inline'` | 现有页面与多个 JS 模块生成的 HTML 含 `style="..."` 行内属性（如 `style="display:none"`、进度条宽度等），需保留行内样式；后续若清理这些 `style` 属性可收紧为 `style-src 'self'; style-src-attr 'none'`（或进一步移除 `'unsafe-inline'`） |
| `img-src` | `'self' data: https:` | 本地图片、内联 SVG、`data:` 图标，以及中转站官网外链 favicon（`https:`；仅在图片来源放开，未放开 `script` / `connect`；`Referrer-Policy: no-referrer` 已避免向图标站点外泄来源页） |
| `connect-src` | `'self'` | 仅同源 `fetch`（接口与假中转站测试除外，生产无外部连接） |
| `font-src` | `'self'` | 仅系统字族，无外部字体 |
| `frame-ancestors` | `'none'` | 禁止被任何页面嵌套（与 `X-Frame-Options: DENY` 呼应，CSP 优先级更高） |
| `base-uri` | `'self'` | 防止 `<base>` 注入篡改相对路径 |
| `form-action` | `'self'` | 表单只允许提交到同源 |
| `object-src` | `'none'` | 禁用插件 / `<object>` / `<embed>` |

说明与观察步骤：

1. **`blob:` 下载**：导出备份 / 导入预览在浏览器内用 `URL.createObjectURL(blob)` 生成下载链接（`assets/js/11-backup.js` 的 `downloadTextFile`）。Report-Only 观察期如 Console 报告涉及 `blob:` 的下载 / 导航违规，先按报告确认来源，再评估是否补充 `blob:`（例如在 `default-src` 之外单独处理）；**不要一开始就放开 `blob:`**。
2. **观察期（约 1 周）**：`Content-Security-Policy-Report-Only` 只报告、不拦截。在浏览器 DevTools Console（含不同页面：登录闸门 / 落地页 / 工作台 / 订阅明细 / 订阅日历 / 接通测试 / 导入导出 / 设置，以及导出、探活、复制 Key、换肤等操作）观察是否有 `Content Security Policy` 违规报告；同时可用 `curl -sI` 确认头已下发。
3. **切换正式策略**：观察约 1 周无违规后，把 `add_header Content-Security-Policy-Report-Only "..."` 改为 `add_header Content-Security-Policy "..."`（策略值不变），`nginx -t && nginx -s reload`，然后重新走一遍核心功能：**登录、列表渲染、记录编辑、导出（加密 `.nestbak` 与明文 JSON）、导入解密、接通测试探活、复制 Key、换肤（浅色 / 深色）**，控制台应无 CSP 拦截错误。如有误拦截，先回退为 `-Report-Only` 再按报告精调策略，不要直接加 `'unsafe-eval'` 或把 `script-src` 放宽为 `'unsafe-inline'`。
4. **报告收集（可选）**：当前未配置 `report-uri` / `report-to`（避免依赖外部上报服务与隐私外泄）；如需集中收集，可在自建同源端点后再加 `report-uri`，且不要将报告端点暴露为公开写入接口。

### 6.3 验收命令

```bash
# 站点页面与静态资源：应见 CSP / nosniff / X-Frame-Options / Referrer-Policy / Permissions-Policy / HSTS
curl -sI https://nest.example.com/ | grep -iE 'content-security|x-content|x-frame|referrer|permissions|strict-transport'
curl -sI https://nest.example.com/assets/js/00-theme-boot.js | grep -iE 'content-security|x-content|x-frame|referrer'

# 接口响应：应见 Content-Type / nosniff / X-Frame-Options / Referrer-Policy / Cache-Control
curl -sI https://nest.example.com/api/auth.php | grep -iE 'content-type|nosniff|x-frame|referrer|cache-control'

# 本机回归（含 T5 静态断言与主题 / 落地页回归）
cd tests && node run-all.js cloud-security.js cloud-theme.js cloud-landing.js cloud.js
```

> 说明：线上生效需用户在宝塔 Nginx 按本节片段配置（对应服务器作业台账 S4；观察 1 周后去 `-Report-Only` 为 S8），应用代码本身不依赖这些头才能运行。

## 7. 审计与事件响应

### 7.1 审计事件与查询

`audit_logs` 字段：`id`、`created_at`（UTC，ISO8601，如 `2026-12-24T00:00:00Z`）、`ip`、`event`、`detail`。

已知事件（来自代码）：

| 事件 | detail 示例 | 说明 |
|---|---|---|
| `login_ok` / `login_fail` | 用户名 | 登录成功 / 失败 |
| `logout` | 用户名 | 主动登出 |
| `lockout` | `ip:用户名` 或 `username:用户名` | 登录 / 再验证 / 导出二次验证 / 备份解密 `decrypt` 触发限流锁定 |
| `reauth_ok` / `reauth_fail` | 用户名 | 敏感操作前再验证成功 / 失败 |
| `password_change` | 用户名 | 修改密码（其他会话版本失效） |
| `key_reveal` | 记录 id | 查看 / 复制明文 API Key（唯一返回明文路径） |
| `export_ok` / `export_fail` | `format=encrypted;count=8` / `bad_password` | 备份导出成功 / 登录密码错误 |
| `decrypt_fail` | `auth` | 加密备份解锁失败（同时计 `login_attempts` 失败） |
| `import` | `mode=replace;total=8;added=8;updated=0` | 导入备份 |
| `audit_alert_sent` / `audit_alert_fail` | `event=lockout;ch=scmax` | 异常事件告警经 SCMax / 邮件发送成功 / 失败（失败不阻断业务；告警白名单与冷却见 §5.5） |

示例查询（只查必要字段，不导出整库；时间条件用 UTC 与 `created_at` 对齐）：

```sql
-- 最近 100 条审计（按需限制列）
SELECT id, created_at, ip, event, detail
FROM audit_logs
ORDER BY id DESC
LIMIT 100;

-- 近 7 天事件类型统计
SELECT event, COUNT(*) AS n
FROM audit_logs
WHERE created_at >= DATE_FORMAT(UTC_TIMESTAMP() - INTERVAL 7 DAY, '%Y-%m-%dT%H:%i:%sZ')
GROUP BY event
ORDER BY n DESC;

-- 敏感操作明细（查看 / 导出 / 导入 / 密码变更）
SELECT created_at, ip, event, detail
FROM audit_logs
WHERE event IN ('key_reveal','export_ok','export_fail','decrypt_fail','import','password_change','lockout')
ORDER BY id DESC
LIMIT 100;

-- 最近登录尝试（失败为主）
SELECT ip, username, attempted_at, success
FROM login_attempts
ORDER BY id DESC
LIMIT 100;

-- 最近导出时间（确认是否有异常导出）
SELECT k, v FROM app_state WHERE k = 'lastExportAt';
```

如需缩小暴露面，可在只读副本 / 临时账号上查询，不要把 `audit_logs` 全量导出到公开位置。

### 7.2 发现异常后的处置

1. **改管理员密码**：登录后修改密码（至少 10 位按字符计、不超过 72 字节，中文字符按 3 字节计）；改密会递增 `session_epoch`，其他已登录会话立即失效。
2. **查看审计与登录尝试**：核对 `login_fail` / `lockout` 的来源 IP、时间；核对 `key_reveal` / `export_ok` / `import` / `password_change` 是否为你本人操作；核对 `app_state.lastExportAt` 与本地文件是否一致。
3. **怀疑 API Key 泄露**：立即到对应官方 / 中转站控制台吊销并重新签发 Key，再在台账中更新（编辑记录填入新 Key）；不要仅依赖 `app_secret` 更换，因为更换后旧记录需重录。
4. **怀疑 `app_secret` 泄露（含服务器 / 备份泄露）**：该密钥下所有已存 Key 都应按明文处理——先到各服务方轮换 API Key，再按 §2 配置新 `app_secret`（旧密文将无法解密，需要重新录入所有 Key）；同时清理可能包含密钥的 env 配置、备份包与日志。
5. **怀疑服务器沦陷**：隔离主机 / 保留取证镜像（含日志），检查 `audit_logs`、Nginx / PHP 日志、是否存在未知定时任务 / 后门文件 / 新增账号；重建服务器后按 §3.4 恢复并更换数据库密码、`app_secret`、管理员密码，确认 `install/`、`install.token` 与历史入口 `api/setup.php` 均已删除。
6. **可疑导出文件**：加密 `.nestbak` 的导出密码只保存在操作者记忆中，服务端不保存；若怀疑导出密码较弱或泄露，重新导出并生成新的强导出密码，旧文件销毁。
7. **记录与复盘**：把事件时间线、处置动作、轮换的凭据类型（不写具体值）记录到运维台账，检查是否需要增加监控告警。
8. **告警送达**：`lockout`、批量 `login_fail`、`export_ok` / `export_fail`、`key_reveal` 会经通知设置中已开启的 Server酱 Max / 邮箱渠道即时推送；若收到非本人操作的告警，按第 1–3 步处置；告警发送结果可在 `audit_logs` 的 `audit_alert_sent` / `audit_alert_fail` 核对（detail 含 `event=<事件>;ch=scmax|mail`）。

## 8. Phase 2 规划（暂不在本版本实现）

- **密钥版本化与轮换 / KMS**：密文携带密钥版本号，支持多密钥并存与渐进重加密；可选接入 KMS / 硬件密钥库，降低「env / 文件密钥 + 数据库同时泄露」的风险。
- **客户端口令模式**：导出 / 查看在浏览器端以用户口令加解密（服务端只存密文或传输密文），进一步隔离服务器 root 风险。
- **磁盘与备份加密自动化**：将 §3 的备份加密、快照加密、密钥与备份分离纳入部署脚本与巡检。
- **扩展字段加密**：如 `note` 等可能含敏感信息的字段按需加密（当前仅 API Key 字段加密）。
- **审计归档与异常告警**：已落地（2027-01-02，V0.51）：`audit_logs` 90 天概率清理 + 异常事件（`lockout` / 批量 `login_fail` / `export_ok`·`export_fail` / `key_reveal`）经现有通知渠道告警，见 §5.5 与 §7.1。

---

修改 `app_secret` 或迁移密钥来源前，请先读 §2.4 的迁移与回退步骤（默认标准拓扑为 `config.php` 的 `app_secret`，迁移到 env / 根外文件属可选进阶）；如与本机实际部署路径不一致，以服务器实际路径为准并同步更新本文。
