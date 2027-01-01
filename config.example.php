<?php
/**
 * Nest台账 · 配置示例
 * 复制为 config.php 后按实际环境填写；config.php 严禁被 Web 直接访问
 * （Nginx 中加入：location = /config.php { deny all; return 404; }）。
 *
 * app_secret（用于加密保存的 API 密钥）读取顺序与推荐用法：
 *   1. 默认标准拓扑：使用本文件下方的 'app_secret' 项（安装向导会自动写入 64 位 hex；手工部署可运行下方 php -r 命令生成）。
 *   2. 可选进阶：PHP-FPM 环境变量 NEST_APP_SECRET（宝塔 PHP-FPM 池配置 env[NEST_APP_SECRET] = ...），
 *      或站点根目录之外的独立密钥文件并用环境变量 NEST_SECRET_FILE 指向它（内容仅密钥一行，权限 chmod 600 或 chmod 640，属主 www:www）。
 * 运行期读取优先级：NEST_APP_SECRET → NEST_SECRET_FILE → 本文件 'app_secret'；
 *   环境变量非空时会优先于并绕过 config.php；若 NEST_SECRET_FILE 指向的文件读不到，
 *   或任一来源值不足 32 位，运行期会硬阻断且不回退到 config.php。
 *   使用默认 config.php 拓扑时请不要设置这两个环境变量（保持为空）。
 * 生成 64 位十六进制随机串：php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
 * 红线：不得更换 app_secret 值（否则历史密文无法解密）；站点备份与数据库备份必须排除 config.php；
 *   Nginx 须配置 location = /config.php { deny all; return 404; }（密钥轮换属 Phase 2，详见 SECURITY.md）。
 */

return [
    'db' => [
        'driver' => 'mysql',        // mysql | sqlite（sqlite 仅用于本地开发）
        'host' => '127.0.0.1',
        'port' => 3306,
        'name' => 'nest_ledger',    // 宝塔中创建的数据库名
        'user' => 'nest_ledger',    // 宝塔中创建的数据库用户
        'pass' => 'CHANGE_ME',      // 数据库密码
        'charset' => 'utf8mb4',
        // 'dsn' => 'sqlite:/www/nest/data/nest.sqlite', // 也可直接指定 DSN（会覆盖上面的字段）
    ],

    // 默认标准项（至少 32 位随机串；安装向导自动写入 64 位 hex；手动部署按上方命令生成 64 位 hex）。
    // 仅当设置了 NEST_APP_SECRET / NEST_SECRET_FILE 时运行期才优先读环境变量；使用 config.php 拓扑时请保持这两个环境变量为空。
    'app_secret' => 'CHANGE_ME_TO_64_HEX_CHARS',

    'session_name' => 'nest_sid',   // 会话 Cookie 名称
    'session_idle' => 7200,         // 闲置多少秒后自动登出（2 小时）
    'login_max_attempts' => 5,      // 同一 IP 在窗口内允许的失败次数
    'login_max_user_attempts' => 5, // 同一用户名在窗口内允许的失败次数（跨 IP 生效）
    'login_window' => 900,          // 限流窗口（秒）
    'reauth_window' => 600,         // 查看明文密钥 / 导出备份等敏感操作的新鲜会话窗口（秒），过期后需再次输入当前密码
    // 仅单层可信反向代理时开启：开启后客户端 IP 取 X-Forwarded-For 最右非空项（非法回退 REMOTE_ADDR）；
    // Nginx 必须 proxy_set_header X-Forwarded-For $remote_addr; 覆写客户端传入值（不要用 $proxy_add_x_forwarded_for 拼接客户端值）
    'trust_proxy' => false,

    // 出站抓取（favicon / 模型列表）默认只允许公网地址，防止 SSRF；
    // 仅在本地用内网服务调试时设为 true，生产环境务必保持 false
    'allow_private_fetch' => false,

    // 站点根地址（用于通知直达链接与日历订阅绝对地址；支持子目录前缀与末尾斜杠，如 https://example.com/nest）
    // 新装由安装向导第 3 步按当前访问地址自动写入；存量站点若缺少此项，Web 触发会回退当前请求域名，
    // 但计划任务 CLI 没有请求上下文，未配置时通知正文不附直达链接，建议补填实际对外访问地址。
    'site_url' => 'https://nest.example.com',
];
