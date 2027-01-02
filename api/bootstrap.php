<?php
/**
 * Nest台账 · 后端公共引导
 * 配置加载、会话、数据库、加密、字段校验、统一 JSON 输出。
 * 兼容 PHP 7.4+（推荐 8.1+）。所有接口均输出 JSON，不输出 HTML。
 */

declare(strict_types=1);

/* 任何 PHP 警告/通知都不得混入 JSON 输出：只写日志，不回显 */
ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);
set_error_handler(function (int $severity, string $message, string $file = '', int $line = 0): bool {
    if (!(error_reporting() & $severity)) {
        return false;
    }
    error_log('[nest] php notice: ' . $message . ' @ ' . $file . ':' . $line);
    return true;
});

const NEST_MAX_BODY = 5242880; // 5 MB
const NEST_CATEGORIES = ['subscription', 'relay'];
const NEST_STATUSES = ['testing', 'ready', 'active', 'used', 'abandoned', 'expired', 'low'];
const NEST_BILLINGS = ['monthly', 'yearly', 'weekly', 'payg', 'free', 'prepaid'];
/* 中转站额度形态（2026-12-21 重构：余额型 / Token 额度型 / 按次型 / 周期额度型；旧值在读写时自动迁移） */
const NEST_RELAY_USAGE_TYPES = ['balance', 'token', 'percall', 'quota'];
const NEST_QUOTA_UNITS = ['CNY', 'credits', 'token'];
const NEST_QUOTA_MAX = 9999999999.9999;
/* 中转站货源分组（官转直连/号池/云渠道/IDE 额度/逆向/客户端专属/聚合/自定义） */
const NEST_SOURCE_GROUPS = ['official', 'pool', 'cloud', 'ide', 'reverse', 'client', 'agg', 'custom'];
/* 中转站模型列表获取时识别到的协议 */
const NEST_PROTOCOLS = ['openai', 'anthropic', 'gemini', 'unknown'];
/* 官方订阅的用量类型（窗口型 / 订阅额度型 / 余额制） */
const NEST_SUBSCRIPTION_USAGE_TYPES = ['window', 'quota', 'balance'];
/* 官方订阅手动用量字段枚举：订阅额度型的计量单位 / 重置周期 */
const NEST_USAGE_UNITS = ['requests', 'points', 'credits', 'tokens', 'money', 'custom'];
const NEST_USAGE_RESET_CYCLES = ['daily', 'weekly', 'monthly', 'billing_cycle'];
const NEST_CURRENCIES = ['CNY', 'USD', 'EUR', 'GBP', 'JPY', 'HKD', 'SGD', 'CAD', 'AUD', 'KRW'];
const NEST_MAX_MODELS = 24;
const NEST_MAX_RECHARGES = 60; /* 单条记录最多保留的充值记录条数（全类型通用） */
const NEST_MAX_TAGS = 5; /* 单条记录最多标签数 */
const NEST_MAX_TAG_LEN = 16; /* 单个标签最多字符数 */

/* 审计日志保留与异常告警（ROADMAP §1.2）：
   - 保留 90 天（同 probe_logs 口径），nest_audit() 写入后按 1/20 概率清理过期行（同 login_attempts 清理口径）；
   - 异常事件（lockout / 批量 login_fail / export_ok / export_fail / key_reveal）经现有通知渠道 scmax/mail 推送纯文本告警。 */
const NEST_AUDIT_RETENTION_DAYS = 90;
const NEST_AUDIT_CLEANUP_PROBABILITY = 20; /* 约 1/N 概率触发旧审计清理 */
const NEST_AUDIT_ALERT_LOGIN_FAIL_COUNT = 8; /* 窗口内 login_fail 达到该次数触发批量登录失败告警 */
const NEST_AUDIT_ALERT_LOGIN_FAIL_WINDOW = 600; /* 批量判定窗口（秒） */
const NEST_AUDIT_ALERT_COOLDOWN_LOCKOUT = 600; /* lockout 冷却（秒，按 detail 键） */
const NEST_AUDIT_ALERT_COOLDOWN_EXPORT = 60; /* export_ok / export_fail 各自冷却（秒） */
const NEST_AUDIT_ALERT_COOLDOWN_KEY_REVEAL = 300; /* key_reveal 冷却（秒，按记录 id 键） */
const NEST_AUDIT_ALERT_COOLDOWN_LOGIN_FAIL_BATCH = 1800; /* 批量 login_fail 全局冷却（秒） */
const NEST_AUDIT_ALERT_STATE_KEY = 'audit.alert.state'; /* app_state 冷却状态键 */
const NEST_AUDIT_ALERT_STATE_TTL = 604800; /* 冷却状态条目保留 7 天 */
const NEST_AUDIT_ALERT_DETAIL_MAX = 200; /* 告警正文 detail 最大字符数 */

/* =========================================================
   配置
   ========================================================= */
/**
 * 安全地判断文件是否存在：open_basedir 限制下的路径探测不得产生警告。
 */
function nest_file_exists(string $file): bool
{
    if ($file === '') {
        return false;
    }
    $basedir = trim((string)ini_get('open_basedir'));
    if ($basedir !== '') {
        $real = @realpath($file);
        if ($real === false) {
            return false;
        }
        $allowed = false;
        foreach (explode(PATH_SEPARATOR, $basedir) as $dir) {
            $dir = rtrim(trim($dir), '/\\');
            if ($dir === '') {
                continue;
            }
            if ($real === $dir || strncmp($real, $dir . DIRECTORY_SEPARATOR, strlen($dir) + 1) === 0) {
                $allowed = true;
                break;
            }
        }
        if (!$allowed) {
            return false;
        }
    }
    return @is_file($file);
}

function nest_config_candidates(): array
{
    $candidates = [];
    $env = getenv('NEST_CONFIG');
    if (is_string($env) && $env !== '') {
        $candidates[] = $env;
    }
    $candidates[] = dirname(__DIR__) . '/config.php';          // 站点根目录（需在 Nginx 中禁止访问）
    $candidates[] = dirname(__DIR__, 2) . '/nest.config.php';  // 站点根目录的上一级
    return $candidates;
}

function nest_config(): array
{
    static $cfg = null;
    if ($cfg !== null) {
        return $cfg;
    }
    foreach (nest_config_candidates() as $file) {
        if (nest_file_exists($file)) {
            $data = require $file;
            if (is_array($data)) {
                $cfg = $data;
                return $cfg;
            }
        }
    }
    nest_fail('服务器未完成配置：缺少 config.php（请把 config.example.php 改名为 config.php 并填写）', 500, ['code' => 'not_configured']);
}

/* =========================================================
   JSON 输出
   ========================================================= */
function nest_security_headers(): void
{
    if (headers_sent()) {
        return;
    }
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    header('Pragma: no-cache');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: no-referrer');
}

function nest_json(array $data, int $status = 200): void
{
    if (!headers_sent()) {
        http_response_code($status);
    }
    nest_security_headers();
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function nest_fail(string $message, int $status = 400, array $extra = []): void
{
    nest_json(array_merge(['ok' => false, 'error' => $message], $extra), $status);
}

function nest_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        return [];
    }
    if (strlen($raw) > NEST_MAX_BODY) {
        nest_fail('请求体过大（上限 5 MB）', 413);
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        nest_fail('请求体不是有效的 JSON', 400);
    }
    return $data;
}

function nest_method(): string
{
    return strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
}

/* =========================================================
   会话与鉴权
   ========================================================= */
function nest_is_https(): bool
{
    if (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off') {
        return true;
    }
    $cfg = nest_config();
    if (!empty($cfg['trust_proxy']) && isset($_SERVER['HTTP_X_FORWARDED_PROTO'])
        && strtolower((string)$_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https') {
        return true;
    }
    return false;
}

function nest_start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $cfg = nest_config();
    $idle = (int)($cfg['session_idle'] ?? 7200);
    /* PHP 会话 GC 生命周期必须晚于应用层闲置登出（idle + 60 秒），且必须在 session_start() 之前设置才生效 */
    ini_set('session.gc_maxlifetime', (string)($idle + 60));
    /* 会话文件保存在站点根内的私有目录 data/sessions（Nginx 已拒绝外部访问 /data/）；
       目录不存在时自动创建 0700；创建失败或不可写则回退 PHP 默认 save_path 并写日志，不让请求失败 */
    $saveDir = dirname(__DIR__) . '/data/sessions';
    if (!is_dir($saveDir)) {
        @mkdir($saveDir, 0700, true);
    }
    if (is_dir($saveDir) && is_writable($saveDir)) {
        if (@session_save_path($saveDir) === false) {
            error_log('[nest] session save path rejected; fallback to default save_path');
        }
    } else {
        error_log('[nest] session save dir unavailable; fallback to default save_path');
    }
    session_name((string)($cfg['session_name'] ?? 'nest_sid'));
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'domain' => '',
        'secure' => nest_is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();

    if (!empty($_SESSION['uid']) && isset($_SESSION['last_active'])
        && (time() - (int)$_SESSION['last_active']) > $idle) {
        session_unset();
        session_destroy();
        session_start();
    }
    $_SESSION['last_active'] = time();
}

function nest_user(): ?array
{
    if (empty($_SESSION['uid'])) {
        return null;
    }
    return ['id' => (int)$_SESSION['uid'], 'username' => (string)($_SESSION['username'] ?? '')];
}

function nest_require_auth(): array
{
    $user = nest_user();
    if (!$user) {
        nest_fail('登录已过期，请重新登录', 401, ['code' => 'unauthorized']);
    }
    if (!nest_session_epoch_valid()) {
        nest_reset_session();
        nest_fail('登录已过期，请重新登录', 401, ['code' => 'unauthorized']);
    }
    return $user;
}

/* =========================================================
   安全基础件：会话版本 / 新鲜会话（再验证）/ 审计日志
   ========================================================= */
/**
 * 会话版本：存于 app_state.session_epoch（缺省 '1'）。
 * 修改密码时递增；其他已登录会话的 $_SESSION['epoch'] 与当前值不一致即失效（401）。
 */
function nest_session_epoch(?PDO $pdo = null): string
{
    $pdo = $pdo ?: nest_db();
    $value = nest_state_get($pdo, 'session_epoch', '1');
    return ($value === null || $value === '') ? '1' : (string)$value;
}

function nest_bump_session_epoch(PDO $pdo): string
{
    $current = (int)nest_session_epoch($pdo);
    if ($current < 1) {
        $current = 1;
    }
    $next = (string)($current + 1);
    nest_state_set($pdo, 'session_epoch', $next);
    return $next;
}

/**
 * 当前会话版本是否仍有效；读不到版本（库 / 表暂不可用）时按有效处理，避免误杀正常会话。
 */
function nest_session_epoch_valid(?PDO $pdo = null): bool
{
    $sessionEpoch = (string)($_SESSION['epoch'] ?? '1');
    try {
        $current = nest_session_epoch($pdo ?: nest_db());
    } catch (Throwable $e) {
        error_log('[nest] session epoch check failed: ' . $e->getMessage());
        return true;
    }
    return hash_equals($current, $sessionEpoch);
}

/** 清空并销毁当前会话（含清理会话 Cookie）；不回显、不抛错 */
function nest_clear_session(): void
{
    $_SESSION = [];
    if (session_status() === PHP_SESSION_ACTIVE) {
        session_unset();
        session_destroy();
    }
    if (!headers_sent() && session_name() !== '') {
        $params = session_get_cookie_params();
        $path = (string)($params['path'] ?? '');
        $samesite = (string)($params['samesite'] ?? '');
        setcookie(session_name(), '', [
            'expires' => time() - 42000,
            'path' => $path !== '' ? $path : '/',
            'domain' => (string)($params['domain'] ?? ''),
            'secure' => !empty($params['secure']),
            'httponly' => true,
            'samesite' => $samesite !== '' ? $samesite : 'Lax',
        ]);
    }
}

/** 销毁旧会话后重新开一个空白会话（如会话版本失效时） */
function nest_reset_session(): void
{
    nest_clear_session();
    if (session_status() !== PHP_SESSION_ACTIVE && !headers_sent()) {
        session_start();
    }
    $_SESSION['last_active'] = time();
}

/** 新鲜会话窗口（秒）：config.php 的 reauth_window，缺省 600 */
function nest_fresh_window(?int $window = null): int
{
    if ($window !== null && $window > 0) {
        return $window;
    }
    $cfg = nest_config();
    $value = (int)($cfg['reauth_window'] ?? 600);
    return $value > 0 ? $value : 600;
}

/** 是否处于新鲜会话窗口内（登录 / 改密 / 再验证时刷新 auth_at） */
function nest_fresh_auth(?int $window = null): bool
{
    if (empty($_SESSION['uid'])) {
        return false;
    }
    $at = isset($_SESSION['auth_at']) ? (int)$_SESSION['auth_at'] : 0;
    return $at > 0 && (time() - $at) <= nest_fresh_window($window);
}

function nest_require_fresh_auth(?int $window = null): void
{
    if (!nest_fresh_auth($window)) {
        nest_fail('请重新输入当前密码以继续', 403, ['code' => 'reauth_required']);
    }
}

/** 校验当前登录用户的密码（改密 / 再验证共用） */
function nest_verify_current_password(PDO $pdo, int $userId, string $password): bool
{
    if ($userId <= 0 || $password === '') {
        return false;
    }
    $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE id = ?');
    $stmt->execute([$userId]);
    $row = $stmt->fetch();
    return $row && password_verify($password, (string)$row['password_hash']);
}

/** 安全截断文本（不依赖会 nest_fail 的校验函数） */
function nest_cut(string $value, int $max): string
{
    $value = trim($value);
    if (function_exists('mb_substr')) {
        return mb_substr($value, 0, $max, 'UTF-8');
    }
    return substr($value, 0, $max);
}

/**
 * 写一条审计行（不触发清理 / 告警评估；供 nest_audit 与告警结果留痕复用）。
 * 失败抛异常，由调用方兜底。
 */
function nest_audit_insert(PDO $pdo, string $event, string $detail = ''): void
{
    $pdo->prepare('INSERT INTO audit_logs (created_at, ip, event, detail) VALUES (?, ?, ?, ?)')
        ->execute([nest_now(), nest_client_ip(), nest_cut($event, 40), nest_cut($detail, 255)]);
}

/**
 * 清理超过保留期（NEST_AUDIT_RETENTION_DAYS=90 天）的 audit_logs 行；
 * 只删 created_at 早于 cutoff 的行（近 90 天绝不误删），失败只记日志不抛异常，返回删除行数。
 */
function nest_audit_cleanup(PDO $pdo, ?int $nowTs = null): int
{
    try {
        $cutoff = gmdate('Y-m-d\TH:i:s\Z', ($nowTs ?? time()) - NEST_AUDIT_RETENTION_DAYS * 86400);
        $stmt = $pdo->prepare('DELETE FROM audit_logs WHERE created_at < ?');
        $stmt->execute([$cutoff]);
        return (int)$stmt->rowCount();
    } catch (Throwable $e) {
        error_log('[nest] audit cleanup failed: ' . $e->getMessage());
        return 0;
    }
}

/** 读取告警冷却状态映射（app_state 键 audit.alert.state；容错返回空数组） */
function nest_audit_alert_state_get(PDO $pdo): array
{
    try {
        $raw = nest_state_get($pdo, NEST_AUDIT_ALERT_STATE_KEY, '');
        if (!is_string($raw) || $raw === '') {
            return [];
        }
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            return [];
        }
        $out = [];
        foreach ($data as $k => $v) {
            if (is_string($k) && $k !== '' && is_array($v) && isset($v['at']) && is_numeric($v['at'])) {
                $out[substr($k, 0, 120)] = ['at' => (int)$v['at'], 'ok' => !empty($v['ok'])];
            }
        }
        return $out;
    } catch (Throwable $e) {
        error_log('[nest] audit alert state read failed: ' . $e->getMessage());
        return [];
    }
}

/**
 * 异常事件告警（ROADMAP §1.2）：仅对 lockout / 批量 login_fail / export_ok / export_fail / key_reveal 评估；
 * 走现有通知渠道（notify.settings.channels.scmax / mail，跟随其开关；凭据复用 notify.secrets / notify.smtp），
 * 按事件冷却去重（app_state 键 audit.alert.state，尝试即记 at）；结果写 audit_alert_sent / audit_alert_fail。
 * 内部全 try/catch：任何失败只记日志与审计，绝不影响 nest_audit 所在业务请求；告警文本不含密码 / 密钥 / 口令。
 */
function nest_audit_alert(PDO $pdo, string $event, string $detail): void
{
    try {
        $now = time();
        /* 仅对白名单异常事件评估；其余事件直接返回（不加载通知库、不查库） */
        if (!in_array($event, ['lockout', 'login_fail', 'export_ok', 'export_fail', 'key_reveal'], true)) {
            return;
        }
        /* 懒加载通知核心库（bootstrap 不常驻加载 notify-core；函数已存在则直接复用） */
        if (!function_exists('nest_notify_send_scmax')) {
            require_once __DIR__ . '/notify-core.php';
        }
        $settings = nest_notify_get_settings($pdo);
        $chSc = !empty($settings['channels']['scmax']);
        $chMail = !empty($settings['channels']['mail']);
        if (!$chSc && !$chMail) {
            return;
        }

        $label = '';
        $key = '';
        $cooldown = 0;
        if ($event === 'lockout') {
            $label = '登录锁定';
            $key = 'lockout:' . substr($detail, 0, 80);
            $cooldown = NEST_AUDIT_ALERT_COOLDOWN_LOCKOUT;
        } elseif ($event === 'login_fail') {
            /* 批量 login_fail：窗口内（含本次）累计达到阈值才告警，全局一条冷却键 */
            $cutoff = gmdate('Y-m-d\TH:i:s\Z', $now - NEST_AUDIT_ALERT_LOGIN_FAIL_WINDOW);
            $cntStmt = $pdo->prepare('SELECT COUNT(*) FROM audit_logs WHERE event = ? AND created_at >= ?');
            $cntStmt->execute(['login_fail', $cutoff]);
            $cnt = (int)$cntStmt->fetchColumn();
            if ($cnt < NEST_AUDIT_ALERT_LOGIN_FAIL_COUNT) {
                return;
            }
            $label = '批量登录失败';
            $key = 'login_fail_batch';
            $cooldown = NEST_AUDIT_ALERT_COOLDOWN_LOGIN_FAIL_BATCH;
            $detail = '近' . (int)round(NEST_AUDIT_ALERT_LOGIN_FAIL_WINDOW / 60) . '分钟内累计 ' . $cnt . ' 次登录失败';
        } elseif ($event === 'export_ok' || $event === 'export_fail') {
            $label = ($event === 'export_ok') ? '备份导出成功' : '备份导出失败';
            $key = 'export:' . $event;
            $cooldown = NEST_AUDIT_ALERT_COOLDOWN_EXPORT;
        } elseif ($event === 'key_reveal') {
            $label = 'API Key 查看';
            $key = 'key_reveal:' . substr($detail, 0, 80);
            $cooldown = NEST_AUDIT_ALERT_COOLDOWN_KEY_REVEAL;
        } else {
            return;
        }

        $state = nest_audit_alert_state_get($pdo);
        if (isset($state[$key]) && ($now - (int)$state[$key]['at']) < $cooldown) {
            return;
        }

        /* 尝试即记冷却时间（无论成败，避免渠道故障时每个事件同步重试拖慢业务请求）；顺带修剪过期条目 */
        $state[$key] = ['at' => $now, 'ok' => false];
        foreach ($state as $k => $v) {
            if (($now - (int)$v['at']) > NEST_AUDIT_ALERT_STATE_TTL) {
                unset($state[$k]);
            }
        }
        try {
            nest_state_set($pdo, NEST_AUDIT_ALERT_STATE_KEY, json_encode($state));
        } catch (Throwable $e) {
            error_log('[nest] audit alert state write failed: ' . $e->getMessage());
        }

        $title = '[Nest台账] 安全告警：' . $label;
        $body = '时间（UTC）：' . gmdate('Y-m-d\TH:i:s\Z', $now) . "\n"
            . '事件：' . $event . "\n"
            . '详情：' . nest_cut($detail, NEST_AUDIT_ALERT_DETAIL_MAX) . "\n"
            . '来源 IP：' . nest_client_ip() . "\n"
            . '请登录后台核对最近的安全审计记录；如非本人操作请立即修改管理员密码。';

        $secrets = ['scmaxKey' => '', 'smtpPass' => ''];
        try {
            $secrets = nest_notify_get_secrets_safe($pdo);
        } catch (Throwable $e) {
            /* 通知凭据不可用（app_secret 异常等）：本次跳过发送并留痕，不影响业务 */
            try {
                nest_audit_insert($pdo, 'audit_alert_fail', 'event=' . $event . ';ch=none');
            } catch (Throwable $e2) {
                error_log('[nest] audit alert record failed');
            }
            return;
        }
        $smtp = $chMail ? nest_notify_smtp_get($pdo) : [];
        $seen = [];
        $anyOk = false;
        foreach (['scmax', 'mail'] as $ch) {
            if ($ch === 'scmax' && !$chSc) {
                continue;
            }
            if ($ch === 'mail' && !$chMail) {
                continue;
            }
            $seen[] = $ch;
            try {
                $res = ($ch === 'scmax')
                    ? nest_notify_send_scmax((string)$secrets['scmaxKey'], $title, $body)
                    : nest_notify_send_smtp($smtp, (string)$secrets['smtpPass'], $title, $body);
            } catch (Throwable $e) {
                $res = ['ok' => false];
            }
            $ok = !empty($res['ok']);
            if ($ok) {
                $anyOk = true;
            }
            try {
                nest_audit_insert($pdo, $ok ? 'audit_alert_sent' : 'audit_alert_fail', 'event=' . $event . ';ch=' . $ch);
            } catch (Throwable $e2) {
                error_log('[nest] audit alert record failed');
            }
        }
        /* 至少一个渠道发送成功则把 ok=true 写回冷却状态（仅作状态记录；冷却仍以 at 为准） */
        if ($anyOk && $seen !== []) {
            try {
                $state[$key]['ok'] = true;
                nest_state_set($pdo, NEST_AUDIT_ALERT_STATE_KEY, json_encode($state));
            } catch (Throwable $e) {
                /* 状态写失败不影响已发送的告警 */
            }
        }
    } catch (Throwable $e) {
        error_log('[nest] audit alert failed: ' . $e->getMessage());
    }
}

/**
 * 写审计日志（事件 + 截断后的非敏感详情）。永不抛错、不影响业务；
 * 调用方负责保证 detail 不含密码、明文密钥、口令或密文。
 * 写入成功后：① 按约 1/20 概率清理 90 天前的旧审计；② 对异常事件评估推送告警（见 nest_audit_alert）。
 */
function nest_audit(string $event, string $detail = ''): void
{
    try {
        $pdo = nest_db();
        nest_audit_insert($pdo, $event, $detail);
        if (random_int(1, NEST_AUDIT_CLEANUP_PROBABILITY) === 1) {
            nest_audit_cleanup($pdo);
        }
        nest_audit_alert($pdo, $event, $detail);
    } catch (Throwable $e) {
        error_log('[nest] audit write failed: ' . $e->getMessage());
    }
}

function nest_csrf(): string
{
    if (empty($_SESSION['csrf']) || !is_string($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf'];
}

function nest_require_csrf(): void
{
    $token = isset($_SERVER['HTTP_X_CSRF_TOKEN']) ? (string)$_SERVER['HTTP_X_CSRF_TOKEN'] : '';
    $session = isset($_SESSION['csrf']) && is_string($_SESSION['csrf']) ? $_SESSION['csrf'] : '';
    if ($token === '' || $session === '' || !hash_equals($session, $token)) {
        nest_fail('安全令牌无效或已过期，请刷新页面后重试', 403, ['code' => 'bad_csrf']);
    }
}

/**
 * 客户端 IP（登录限流 / 审计共用口径）。
 * trust_proxy 仅应在「单层可信反向代理」时开启：Nginx 必须用
 * proxy_set_header X-Forwarded-For $remote_addr; 覆写客户端传入值
 * （不要用 $proxy_add_x_forwarded_for 拼接客户端值）。
 * 开启后取 X-Forwarded-For 最右非空项并校验为合法 IP，否则回退 REMOTE_ADDR；
 * 未开启时始终使用 REMOTE_ADDR（忽略客户端可伪造的 XFF）。
 */
function nest_client_ip(): string
{
    $cfg = nest_config();
    $remote = substr((string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0'), 0, 64);
    if (!empty($cfg['trust_proxy']) && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
        $parts = explode(',', (string)$_SERVER['HTTP_X_FORWARDED_FOR']);
        for ($i = count($parts) - 1; $i >= 0; $i--) {
            $cand = trim((string)$parts[$i]);
            if ($cand === '') {
                continue;
            }
            if (filter_var($cand, FILTER_VALIDATE_IP)) {
                return substr($cand, 0, 64);
            }
            break; /* 最右非空项非法：回退 REMOTE_ADDR，不向左取可能被伪造的项 */
        }
    }
    return $remote;
}

/* =========================================================
   登录限流（IP + 用户名双维度；登录 / 再验证 / 导出二次验证共用）
   ========================================================= */
/** 限流配置：IP / 用户名阈值与窗口（下限保护 ≥1、≥60） */
function nest_login_cfg(): array
{
    $cfg = nest_config();
    $maxIp = (int)($cfg['login_max_attempts'] ?? 5);
    $maxUser = (int)($cfg['login_max_user_attempts'] ?? 5);
    $window = (int)($cfg['login_window'] ?? 900);
    return [
        'max_ip' => max(1, $maxIp),
        'max_user' => max(1, $maxUser),
        'window' => max(60, $window),
    ];
}

/** 清理窗口 4 倍之前的旧失败记录（保留近窗口数据供锁定判断） */
function nest_login_cleanup(PDO $pdo, array $lc): void
{
    try {
        $window = (int)($lc['window'] ?? 900);
        $pdo->prepare('DELETE FROM login_attempts WHERE attempted_at < ?')
            ->execute([time() - ($window * 4)]);
    } catch (Throwable $e) {
        error_log('[nest] login cleanup failed: ' . $e->getMessage());
    }
}

/**
 * 窗口内双维度锁定检查：IP 失败数 ≥ max_ip 或 用户名失败数 ≥ max_user（空用户名不统计）
 * 命中返回 'ip' / 'username'，否则 null；查询异常按未锁定处理并记日志。
 */
function nest_login_lock_status(PDO $pdo, string $ip, string $username, array $lc): ?string
{
    $since = time() - (int)($lc['window'] ?? 900);
    $maxIp = max(1, (int)($lc['max_ip'] ?? 5));
    $maxUser = max(1, (int)($lc['max_user'] ?? 5));
    try {
        $stmt = $pdo->prepare('SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND success = 0 AND attempted_at >= ?');
        $stmt->execute([$ip, $since]);
        if ((int)$stmt->fetchColumn() >= $maxIp) {
            return 'ip';
        }
        if ($username !== '') {
            $stmt = $pdo->prepare('SELECT COUNT(*) FROM login_attempts WHERE username = ? AND success = 0 AND attempted_at >= ?');
            $stmt->execute([$username, $since]);
            if ((int)$stmt->fetchColumn() >= $maxUser) {
                return 'username';
            }
        }
    } catch (Throwable $e) {
        error_log('[nest] login lock check failed: ' . $e->getMessage());
    }
    return null;
}

/** 记录一次登录 / 再验证尝试（用户名截断 64；写入失败只记日志，不影响主流程） */
function nest_login_record_attempt(PDO $pdo, string $ip, string $username, bool $success): void
{
    try {
        $pdo->prepare('INSERT INTO login_attempts (ip, username, attempted_at, success) VALUES (?, ?, ?, ?)')
            ->execute([substr($ip, 0, 64), nest_cut($username, 64), time(), $success ? 1 : 0]);
    } catch (Throwable $e) {
        error_log('[nest] login attempt record failed: ' . $e->getMessage());
    }
}

/* =========================================================
   数据库
   ========================================================= */
function nest_driver(): string
{
    $cfg = nest_config();
    $db = $cfg['db'] ?? [];
    if (!empty($db['dsn'])) {
        return strtolower(substr((string)$db['dsn'], 0, strpos((string)$db['dsn'] . ':', ':')));
    }
    return strtolower((string)($db['driver'] ?? 'mysql'));
}

function nest_db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $cfg = nest_config();
    $db = $cfg['db'] ?? [];
    if (!empty($db['dsn'])) {
        $dsn = (string)$db['dsn'];
    } elseif (strtolower((string)($db['driver'] ?? 'mysql')) === 'sqlite') {
        $path = (string)($db['path'] ?? (dirname(__DIR__) . '/data/nest.sqlite'));
        $dir = dirname($path);
        if (!is_dir($dir)) {
            @mkdir($dir, 0700, true);
        }
        $dsn = 'sqlite:' . $path;
    } else {
        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=%s',
            (string)($db['host'] ?? '127.0.0.1'),
            (int)($db['port'] ?? 3306),
            (string)($db['name'] ?? ''),
            (string)($db['charset'] ?? 'utf8mb4')
        );
    }
    try {
        $pdo = new PDO($dsn, isset($db['user']) ? (string)$db['user'] : null, isset($db['pass']) ? (string)$db['pass'] : null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    } catch (PDOException $e) {
        error_log('[nest] db connect failed: ' . $e->getMessage());
        nest_fail('数据库连接失败，请检查 config.php 配置', 500, ['code' => 'db_error']);
    }
    if (nest_driver() === 'sqlite') {
        $pdo->exec('PRAGMA foreign_keys = ON');
    }
    nest_ensure_schema($pdo);
    return $pdo;
}

function nest_table_exists(PDO $pdo, string $table): bool
{
    try {
        if (nest_driver() === 'sqlite') {
            $stmt = $pdo->prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?");
            $stmt->execute([$table]);
            return (bool)$stmt->fetchColumn();
        }
        /* MySQL 不支持把 SHOW 语句放进预处理协议，改用 information_schema */
        $stmt = $pdo->prepare('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?');
        $stmt->execute([$table]);
        return (int)$stmt->fetchColumn() > 0;
    } catch (Throwable $e) {
        return false;
    }
}

/**
 * 是否已存在管理员账号：直接查表，不依赖「表是否存在」的探测结果。
 */
function nest_users_exist(PDO $pdo): bool
{
    try {
        return (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() > 0;
    } catch (Throwable $e) {
        return false;
    }
}

function nest_columns(PDO $pdo, string $table): array
{
    try {
        if (nest_driver() === 'sqlite') {
            $rows = $pdo->query('PRAGMA table_info(' . $table . ')')->fetchAll();
            return array_map(function ($r) { return (string)$r['name']; }, $rows);
        }
        $stmt = $pdo->prepare('SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?');
        $stmt->execute([$table]);
        return array_map('strval', $stmt->fetchAll(PDO::FETCH_COLUMN));
    } catch (Throwable $e) {
        return [];
    }
}

/**
 * 幂等迁移：为已存在的 records 表补齐后加的列（老版本升级无需手动执行 SQL）。
 */
function nest_ensure_schema(PDO $pdo): void
{
    static $done = false;
    if ($done) {
        return;
    }
    $done = true;
    /* 审计日志表（新表；不依赖 records 是否已存在） */
    if (!nest_table_exists($pdo, 'audit_logs')) {
        try {
            if (nest_driver() === 'sqlite') {
                $pdo->exec("CREATE TABLE IF NOT EXISTS audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_at VARCHAR(40) NOT NULL,
                    ip VARCHAR(64) NOT NULL DEFAULT '',
                    event VARCHAR(40) NOT NULL,
                    detail VARCHAR(255) NOT NULL DEFAULT ''
                )");
                $pdo->exec('CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON audit_logs (created_at)');
            } else {
                $pdo->exec("CREATE TABLE IF NOT EXISTS audit_logs (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    created_at VARCHAR(40) NOT NULL,
                    ip VARCHAR(64) NOT NULL DEFAULT '',
                    event VARCHAR(40) NOT NULL,
                    detail VARCHAR(255) NOT NULL DEFAULT '',
                    PRIMARY KEY (id),
                    KEY idx_audit_logs_time (created_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $e) {
            error_log('[nest] create audit_logs failed: ' . $e->getMessage());
        }
    }
    /* 接通测试历史日志表（新表；不依赖 records 是否已存在） */
    if (!nest_table_exists($pdo, 'probe_logs')) {
        try {
            if (nest_driver() === 'sqlite') {
                $pdo->exec("CREATE TABLE IF NOT EXISTS probe_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    record_id VARCHAR(80) NOT NULL,
                    tested_at VARCHAR(40) NOT NULL,
                    ok TINYINT(1) NOT NULL DEFAULT 0,
                    http_status INTEGER NULL,
                    latency_ms INTEGER NULL,
                    protocol VARCHAR(16) NOT NULL DEFAULT '',
                    model_count INTEGER NULL,
                    message VARCHAR(200) NOT NULL DEFAULT ''
                )");
                $pdo->exec('CREATE INDEX IF NOT EXISTS idx_probe_logs_record_time ON probe_logs (record_id, tested_at)');
            } else {
                $pdo->exec("CREATE TABLE IF NOT EXISTS probe_logs (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    record_id VARCHAR(80) NOT NULL,
                    tested_at VARCHAR(40) NOT NULL,
                    ok TINYINT(1) NOT NULL DEFAULT 0,
                    http_status SMALLINT NULL,
                    latency_ms INT NULL,
                    protocol VARCHAR(16) NOT NULL DEFAULT '',
                    model_count INT NULL,
                    message VARCHAR(200) NOT NULL DEFAULT '',
                    PRIMARY KEY (id),
                    KEY idx_probe_logs_record_time (record_id, tested_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $e) {
            error_log('[nest] create probe_logs failed: ' . $e->getMessage());
        }
    }
    /* 到期通知去重表（只记成功发送；record_id + level + due_date + channel 四元组唯一；不依赖 records 是否已存在） */
    if (!nest_table_exists($pdo, 'notify_dedupe')) {
        try {
            if (nest_driver() === 'sqlite') {
                $pdo->exec("CREATE TABLE IF NOT EXISTS notify_dedupe (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    record_id VARCHAR(80) NOT NULL,
                    level VARCHAR(4) NOT NULL,
                    due_date VARCHAR(10) NOT NULL,
                    channel VARCHAR(16) NOT NULL,
                    sent_at VARCHAR(40) NOT NULL
                )");
                $pdo->exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_notify_dedupe ON notify_dedupe (record_id, level, due_date, channel)');
            } else {
                $pdo->exec("CREATE TABLE IF NOT EXISTS notify_dedupe (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    record_id VARCHAR(80) NOT NULL,
                    level VARCHAR(4) NOT NULL,
                    due_date VARCHAR(10) NOT NULL,
                    channel VARCHAR(16) NOT NULL,
                    sent_at VARCHAR(40) NOT NULL,
                    PRIMARY KEY (id),
                    UNIQUE KEY uq_notify_dedupe (record_id, level, due_date, channel)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $e) {
            error_log('[nest] create notify_dedupe failed: ' . $e->getMessage());
        }
    }
    /* 到期通知发送日志表（最多保留最近 50 条；不依赖 records 是否已存在） */
    if (!nest_table_exists($pdo, 'notify_logs')) {
        try {
            if (nest_driver() === 'sqlite') {
                $pdo->exec("CREATE TABLE IF NOT EXISTS notify_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_at VARCHAR(40) NOT NULL,
                    channel VARCHAR(16) NOT NULL,
                    record_id VARCHAR(80) NOT NULL DEFAULT '',
                    record_name VARCHAR(200) NOT NULL DEFAULT '',
                    level VARCHAR(4) NOT NULL DEFAULT '',
                    due_date VARCHAR(10) NOT NULL DEFAULT '',
                    kind VARCHAR(12) NOT NULL DEFAULT 'remind',
                    ok TINYINT(1) NOT NULL DEFAULT 0,
                    status_code INTEGER NULL,
                    message VARCHAR(300) NOT NULL DEFAULT ''
                )");
                $pdo->exec('CREATE INDEX IF NOT EXISTS idx_notify_logs_time ON notify_logs (created_at)');
            } else {
                $pdo->exec("CREATE TABLE IF NOT EXISTS notify_logs (
                    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                    created_at VARCHAR(40) NOT NULL,
                    channel VARCHAR(16) NOT NULL,
                    record_id VARCHAR(80) NOT NULL DEFAULT '',
                    record_name VARCHAR(200) NOT NULL DEFAULT '',
                    level VARCHAR(4) NOT NULL DEFAULT '',
                    due_date VARCHAR(10) NOT NULL DEFAULT '',
                    kind VARCHAR(12) NOT NULL DEFAULT 'remind',
                    ok TINYINT(1) NOT NULL DEFAULT 0,
                    status_code SMALLINT NULL,
                    message VARCHAR(300) NOT NULL DEFAULT '',
                    PRIMARY KEY (id),
                    KEY idx_notify_logs_time (created_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $e) {
            error_log('[nest] create notify_logs failed: ' . $e->getMessage());
        }
    }
    /* 到期通知并发锁表（含 owner 防误删；不依赖 records 是否已存在） */
    if (!nest_table_exists($pdo, 'notify_locks')) {
        try {
            if (nest_driver() === 'sqlite') {
                $pdo->exec("CREATE TABLE IF NOT EXISTS notify_locks (
                    name VARCHAR(32) NOT NULL PRIMARY KEY,
                    owner VARCHAR(64) NOT NULL DEFAULT '',
                    locked_at VARCHAR(40) NOT NULL
                )");
            } else {
                $pdo->exec("CREATE TABLE IF NOT EXISTS notify_locks (
                    name VARCHAR(32) NOT NULL,
                    owner VARCHAR(64) NOT NULL DEFAULT '',
                    locked_at VARCHAR(40) NOT NULL,
                    PRIMARY KEY (name)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            }
        } catch (Throwable $e) {
            error_log('[nest] create notify_locks failed: ' . $e->getMessage());
        }
    }
    /* 登录限流：用户名维度索引（旧库自动补建；失败仅记日志） */
    if (nest_table_exists($pdo, 'login_attempts')) {
        try {
            if (nest_driver() === 'sqlite') {
                $pdo->exec('CREATE INDEX IF NOT EXISTS idx_login_attempts_user_time ON login_attempts (username, attempted_at)');
            } else {
                $stmt = $pdo->prepare("SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = 'login_attempts' AND index_name = 'idx_login_attempts_user_time'");
                $stmt->execute();
                if ((int)$stmt->fetchColumn() === 0) {
                    $pdo->exec('ALTER TABLE login_attempts ADD INDEX idx_login_attempts_user_time (username, attempted_at)');
                }
            }
        } catch (Throwable $e) {
            error_log('[nest] ensure login_attempts index failed: ' . $e->getMessage());
        }
    }
    if (!nest_table_exists($pdo, 'records')) {
        return;
    }
    $cols = nest_columns($pdo, 'records');
    if (!$cols) {
        return;
    }
    $need = [
        'usage_type' => "VARCHAR(16) NOT NULL DEFAULT ''",
        'usage_param_a' => "VARCHAR(80) NOT NULL DEFAULT ''",
        'usage_param_b' => "VARCHAR(80) NOT NULL DEFAULT ''",
        'source_group' => "VARCHAR(16) NOT NULL DEFAULT ''",
        'favicon_url' => "VARCHAR(400) NOT NULL DEFAULT ''",
        'protocol' => "VARCHAR(16) NOT NULL DEFAULT ''",
        'models_fetched_at' => 'VARCHAR(40) NULL',
        'recharges' => 'TEXT NULL',
        'tags' => 'TEXT NULL',
        'probe_status' => "VARCHAR(8) NOT NULL DEFAULT ''",
        'probe_http' => 'SMALLINT NULL',
        'probe_latency_ms' => 'INT NULL',
        'probe_protocol' => "VARCHAR(16) NOT NULL DEFAULT ''",
        'probe_models' => 'INT NULL',
        'probe_message' => "VARCHAR(200) NOT NULL DEFAULT ''",
        'probe_tested_at' => 'VARCHAR(40) NULL',
        'quota_balance' => 'DECIMAL(14,4) NULL',
        'quota_unit' => "VARCHAR(16) NOT NULL DEFAULT 'CNY'",
        'quota_base' => 'DECIMAL(14,4) NULL',
        'quota_updated_at' => 'VARCHAR(40) NULL',
        'usage_updated_at' => 'VARCHAR(40) NULL',
        'usage_win5_pct' => 'DECIMAL(5,2) NULL',
        'usage_week_pct' => 'DECIMAL(5,2) NULL',
        'usage_unit' => "VARCHAR(16) NOT NULL DEFAULT ''",
        'usage_unit_label' => "VARCHAR(16) NOT NULL DEFAULT ''",
        'usage_total' => 'DECIMAL(14,4) NULL',
        'usage_used' => 'DECIMAL(14,4) NULL',
        'usage_reset_cycle' => "VARCHAR(16) NOT NULL DEFAULT ''",
        'addon_balance' => 'DECIMAL(14,4) NULL',
        'usage_balance' => 'DECIMAL(14,4) NULL',
    ];
    foreach ($need as $name => $def) {
        if (in_array($name, $cols, true)) {
            continue;
        }
        try {
            $pdo->exec('ALTER TABLE records ADD COLUMN ' . $name . ' ' . $def);
        } catch (Throwable $e) {
            error_log('[nest] migrate column failed: ' . $name . ' - ' . $e->getMessage());
        }
    }
    /* 旧库额度列曾为 DECIMAL(12,2)：自动扩到四位小数（MySQL 会截断小数，SQLite 不限制） */
    if (nest_driver() === 'mysql') {
        try {
            $stmt = $pdo->query("SELECT column_name AS col, numeric_scale AS scale FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'records' AND column_name IN ('quota_balance', 'quota_base')");
            foreach ($stmt->fetchAll() as $col) {
                $name = (string)($col['col'] ?? '');
                $scale = (int)($col['scale'] ?? 0);
                if (($name === 'quota_balance' || $name === 'quota_base') && $scale < 4) {
                    $pdo->exec('ALTER TABLE records MODIFY COLUMN ' . $name . ' DECIMAL(14,4) NULL');
                }
            }
        } catch (Throwable $e) {
            error_log('[nest] widen quota columns failed: ' . $e->getMessage());
        }
    }
}

function nest_state_get(PDO $pdo, string $key, ?string $default = null): ?string
{
    $stmt = $pdo->prepare('SELECT v FROM app_state WHERE k = ?');
    $stmt->execute([$key]);
    $row = $stmt->fetch();
    return $row ? (string)$row['v'] : $default;
}

function nest_state_set(PDO $pdo, string $key, ?string $value): void
{
    $driver = nest_driver();
    if ($driver === 'mysql') {
        $sql = 'INSERT INTO app_state (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)';
    } else {
        $sql = 'INSERT INTO app_state (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v';
    }
    $pdo->prepare($sql)->execute([$key, $value]);
}

/* =========================================================
   API 密钥加密（AES-256-GCM，密钥来自 nest_app_secret() 派生的 SHA-256）
   ========================================================= */
/**
 * 服务器密钥三态判定（用于派生 API 密钥加密的 AES-256-GCM 密钥），本函数永不中断请求（不调用 nest_fail / exit）。
 * 读取顺序：环境变量 NEST_APP_SECRET（trim 后非空）→ 环境变量 NEST_SECRET_FILE 指向的文件
 * （Unix 下权限过宽仅记 error_log 警告不阻断；内容 trim 后为空按未配置处理）→ config.php 的 app_secret（兼容回退）。
 * 返回 ['ok' => bool, 'secret' => ?string, 'reason' => 'ok'|'unconfigured'|'unreadable'|'too_short']：
 * - ok：拿到至少 32 位密钥（任一来源给出非空值后不再回退下一来源）；
 * - unreadable：NEST_SECRET_FILE 已设置但文件读不到 → 必须阻断，不回退 config.php（防换钥建站后旧密文解不开）；
 * - too_short：某一来源给出非空值但不足 32 位 → 不回退下一来源；
 * - unconfigured：三处来源都没有给出非空值（含空文件、空白 env、config 无 app_secret）。
 * 任何错误信息都不回显密钥内容。进程内静态缓存（每个 HTTP 请求独立进程；CLI 多场景需各自启动独立进程）。
 */
function nest_app_secret_or_null(): array
{
    static $result = null;
    if ($result !== null) {
        return $result;
    }
    $result = ['ok' => false, 'secret' => null, 'reason' => 'unconfigured'];
    $secret = trim((string)getenv('NEST_APP_SECRET'));
    if ($secret === '') {
        $file = trim((string)getenv('NEST_SECRET_FILE'));
        if ($file !== '') {
            $raw = @file_get_contents($file);
            if ($raw === false) {
                $result['reason'] = 'unreadable';
                return $result;
            }
            if (DIRECTORY_SEPARATOR !== '\\') {
                $perms = @fileperms($file);
                if ($perms !== false && ($perms & 0077) !== 0) {
                    error_log('[nest] secret file permission too open');
                }
            }
            $secret = trim($raw);
        }
    }
    if ($secret === '') {
        /* 仅在有可读配置文件时才调用 nest_config()（缺文件时它会结束请求），保证本函数不中断 */
        foreach (nest_config_candidates() as $cfgFile) {
            if (!nest_file_exists($cfgFile)) {
                continue;
            }
            $cfg = nest_config();
            $secret = trim((string)($cfg['app_secret'] ?? ''));
            break;
        }
    }
    if ($secret === '') {
        return $result;
    }
    if (strlen($secret) < 32) {
        $result['reason'] = 'too_short';
        return $result;
    }
    $result = ['ok' => true, 'secret' => $secret, 'reason' => 'ok'];
    return $result;
}

/**
 * 服务器密钥（供加密 / 解密使用）：单一实现，取 nest_app_secret_or_null()；
 * 失败时按原因 nest_fail 退出（500 code=no_secret），错误信息不回显密钥。
 */
function nest_app_secret(): string
{
    static $secret = null;
    if ($secret !== null) {
        return $secret;
    }
    $r = nest_app_secret_or_null();
    if (!$r['ok']) {
        if ($r['reason'] === 'unreadable') {
            nest_fail('服务器密钥文件无法读取（NEST_SECRET_FILE）', 500, ['code' => 'no_secret']);
        }
        nest_fail('服务器未配置 app_secret（需至少 32 位随机字符串，可用环境变量 NEST_APP_SECRET 或 NEST_SECRET_FILE）', 500, ['code' => 'no_secret']);
    }
    $secret = (string)$r['secret'];
    return $secret;
}

function nest_secret_key(): string
{
    return hash('sha256', nest_app_secret(), true);
}

function nest_encrypt(string $plain): string
{
    if ($plain === '') {
        return '';
    }
    $key = nest_secret_key();
    $iv = random_bytes(12);
    $tag = '';
    $cipher = openssl_encrypt($plain, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag, '', 16);
    if ($cipher === false) {
        nest_fail('密钥加密失败', 500);
    }
    return 'v1:' . base64_encode($iv . $tag . $cipher);
}

function nest_decrypt(string $stored): string
{
    if ($stored === '' || strncmp($stored, 'v1:', 3) !== 0) {
        return '';
    }
    $bin = base64_decode(substr($stored, 3), true);
    if ($bin === false || strlen($bin) < 28) {
        return '';
    }
    $iv = substr($bin, 0, 12);
    $tag = substr($bin, 12, 16);
    $cipher = substr($bin, 28);
    $plain = openssl_decrypt($cipher, 'aes-256-gcm', nest_secret_key(), OPENSSL_RAW_DATA, $iv, $tag);
    return $plain === false ? '' : $plain;
}

/** 与前端 maskKey 保持一致的脱敏规则 */
function nest_mask(string $key): string
{
    $len = function_exists('mb_strlen') ? mb_strlen($key, 'UTF-8') : strlen($key);
    if ($len === 0) {
        return '';
    }
    if ($len <= 4) {
        return str_repeat('•', max(4, $len));
    }
    if ($len <= 8) {
        return '••••••••';
    }
    if ($len <= 12) {
        $head = function_exists('mb_substr') ? mb_substr($key, 0, 2, 'UTF-8') : substr($key, 0, 2);
        $tail = function_exists('mb_substr') ? mb_substr($key, -2, null, 'UTF-8') : substr($key, -2);
        return $head . '••••••' . $tail;
    }
    $prefix = (int)min(5, max(2, (int)floor($len * 0.18)));
    $head = function_exists('mb_substr') ? mb_substr($key, 0, $prefix, 'UTF-8') : substr($key, 0, $prefix);
    $tail = function_exists('mb_substr') ? mb_substr($key, -4, null, 'UTF-8') : substr($key, -4);
    return $head . '••••••••••' . $tail;
}

/* =========================================================
   字段校验
   ========================================================= */
function nest_str($value, int $max): string
{
    if ($value === null) {
        return '';
    }
    if (is_array($value) || is_object($value) || is_bool($value)) {
        nest_fail('字段类型错误', 400);
    }
    $s = trim((string)$value);
    if (function_exists('mb_substr')) {
        if (mb_strlen($s, 'UTF-8') > $max) {
            $s = mb_substr($s, 0, $max, 'UTF-8');
        }
    } elseif (strlen($s) > $max) {
        $s = substr($s, 0, $max);
    }
    return $s;
}

function nest_url($value, int $max = 400): string
{
    $s = nest_str($value, $max);
    if ($s === '') {
        return '';
    }
    if (preg_match('/\s/', $s)) {
        nest_fail('地址中不能包含空格', 400);
    }
    if (!preg_match('~^[a-z][a-z0-9+.\-]*://~i', $s)) {
        $s = 'https://' . $s;
    }
    $parts = parse_url($s);
    if (!$parts || empty($parts['scheme']) || empty($parts['host'])
        || !in_array(strtolower((string)$parts['scheme']), ['http', 'https'], true)) {
        nest_fail('地址无效，仅支持 http(s) 链接', 400);
    }
    return $s;
}

function nest_money($value): ?float
{
    if ($value === null || $value === '') {
        return null;
    }
    if (!is_numeric($value)) {
        nest_fail('金额格式错误', 400);
    }
    $n = (float)$value;
    if (!is_finite($n) || $n < 0 || $n > 99999999.99) {
        nest_fail('金额超出允许范围', 400);
    }
    return round($n, 2);
}

function nest_date($value): ?string
{
    $s = nest_str($value, 40);
    if ($s === '') {
        return null;
    }
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $s, $m)) {
        if (!checkdate((int)$m[2], (int)$m[3], (int)$m[1])) {
            return null;
        }
        return $s;
    }
    $ts = strtotime($s);
    if ($ts === false) {
        return null;
    }
    return gmdate('Y-m-d\TH:i:s\Z', $ts);
}

function nest_models($value): array
{
    if ($value === null || $value === '') {
        return [];
    }
    if (is_string($value)) {
        $value = preg_split('/[,，、\n\r\t]+/u', $value);
    }
    if (!is_array($value)) {
        nest_fail('模型列表格式错误', 400);
    }
    $out = [];
    $seen = [];
    foreach ($value as $item) {
        $name = nest_str($item, 80);
        if ($name === '') {
            continue;
        }
        $key = strtolower($name);
        if (isset($seen[$key])) {
            continue;
        }
        $seen[$key] = true;
        $out[] = $name;
        if (count($out) >= NEST_MAX_MODELS) {
            break;
        }
    }
    return $out;
}

/**
 * 归一化标签（全类型记录）：去首尾空白、压缩内部空白、去重（不区分大小写），
 * 单个最多 16 字符、最多 5 个；接受数组或逗号 / 顿号 / 换行分隔的文本。
 */
function nest_tags($value): array
{
    if (is_string($value)) {
        $value = preg_split('/[,，、\n\r]+/u', $value);
    }
    if (!is_array($value)) {
        return [];
    }
    $out = [];
    $seen = [];
    foreach ($value as $item) {
        if (is_array($item) || is_object($item) || is_bool($item) || $item === null) {
            continue;
        }
        $tag = str_replace(["\r", "\n", "\t"], ' ', (string)$item);
        $tag = trim((string)preg_replace('/\s+/u', ' ', $tag));
        if ($tag === '') {
            continue;
        }
        if (function_exists('mb_substr')) {
            $tag = trim(mb_substr($tag, 0, NEST_MAX_TAG_LEN, 'UTF-8'));
            $key = function_exists('mb_strtolower') ? mb_strtolower($tag, 'UTF-8') : strtolower($tag);
        } else {
            $tag = trim(substr($tag, 0, NEST_MAX_TAG_LEN));
            $key = strtolower($tag);
        }
        if ($tag === '' || isset($seen[$key])) {
            continue;
        }
        $seen[$key] = true;
        $out[] = $tag;
        if (count($out) >= NEST_MAX_TAGS) {
            break;
        }
    }
    return $out;
}

function nest_decode_tags($raw): array
{
    if (is_array($raw)) {
        return nest_tags($raw);
    }
    if (!is_string($raw) || trim($raw) === '') {
        return [];
    }
    $list = json_decode($raw, true);
    if (!is_array($list)) {
        return [];
    }
    return nest_tags($list);
}

/**
 * 归一化充值记录（全类型记录：官方订阅 / 中转站 / 免费）：[{id, date, amount, note}]。
 * 非法 / 空金额条目直接跳过，兼容旧备份与手工导出的脏数据。
 */
function nest_recharges($value): array
{
    if (!is_array($value)) {
        return [];
    }
    $out = [];
    foreach ($value as $item) {
        if (!is_array($item)) {
            continue;
        }
        $rawAmount = $item['amount'] ?? null;
        if (!is_numeric($rawAmount)) {
            continue;
        }
        $amount = round((float)$rawAmount, 2);
        if (!is_finite($amount) || $amount <= 0 || $amount > 99999999.99) {
            continue;
        }
        $date = nest_date($item['date'] ?? null);
        if ($date !== null && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            $date = substr($date, 0, 10);
        }
        $note = nest_str($item['note'] ?? '', 60);
        $rid = nest_str($item['id'] ?? '', 40);
        if (!preg_match('/^[A-Za-z0-9_-]{1,40}$/', $rid)) {
            $rid = 'rc' . bin2hex(random_bytes(4));
        }
        $out[] = ['id' => $rid, 'date' => $date, 'amount' => $amount, 'note' => $note];
        if (count($out) >= NEST_MAX_RECHARGES) {
            break;
        }
    }
    return $out;
}

/* =========================================================
   中转站计费体系（2026-12-21）：额度数值、旧值迁移、字段归一
   ========================================================= */
function nest_join_note(string $base, string $add): string
{
    $a = trim($base);
    $b = trim($add);
    if ($b === '') {
        $out = $a;
    } elseif ($a === '' || strpos($a, $b) !== false) {
        $out = $a === '' ? $b : $a;
    } else {
        $out = $a . ' · ' . $b;
    }
    if (function_exists('mb_substr')) {
        return mb_substr($out, 0, 80, 'UTF-8');
    }
    return substr($out, 0, 80);
}

/** 解析额度数值（支持 130000000 / 1.3亿 / 2万 / 12,800 / 5000 Credits）；返回 ['ok'=>bool,'value'=>?float] */
function nest_quota_parse_num($value): array
{
    if ($value === null || $value === '') {
        return ['ok' => true, 'value' => null];
    }
    if (is_int($value) || is_float($value)) {
        $n = round((float)$value, 4);
        if (!is_finite($n) || $n < 0 || $n > NEST_QUOTA_MAX) {
            return ['ok' => false, 'value' => null];
        }
        return ['ok' => true, 'value' => $n];
    }
    if (!is_string($value)) {
        return ['ok' => false, 'value' => null];
    }
    $s = trim($value);
    if ($s === '') {
        return ['ok' => true, 'value' => null];
    }
    $s = preg_replace('/[,\s，]/u', '', $s);
    $s = preg_replace('/^[¥￥$€£₩]+/u', '', $s);
    $mult = 1;
    $numPart = '';
    if (preg_match('/^(\d+(?:\.\d+)?)(亿|万|[kKmMwW])(?:[a-zA-Z\x{4e00}-\x{9fa5}]*)$/u', $s, $m)) {
        $numPart = $m[1];
        $unit = $m[2];
        if ($unit === '亿') {
            $mult = 100000000;
        } elseif ($unit === '万' || strtolower($unit) === 'w') {
            $mult = 10000;
        } elseif (strtolower($unit) === 'k') {
            $mult = 1000;
        } else {
            $mult = 1000000;
        }
    } elseif (preg_match('/^(\d+(?:\.\d+)?)[a-zA-Z\x{4e00}-\x{9fa5}%]+$/u', $s, $m)) {
        $numPart = $m[1];
    } elseif (preg_match('/^\d+(?:\.\d+)?$/', $s)) {
        $numPart = $s;
    } else {
        return ['ok' => false, 'value' => null];
    }
    $n = round((float)$numPart * $mult, 4);
    if (!is_finite($n) || $n < 0 || $n > NEST_QUOTA_MAX) {
        return ['ok' => false, 'value' => null];
    }
    return ['ok' => true, 'value' => $n];
}

function nest_quota_number($value): ?float
{
    if (is_array($value) || is_object($value) || is_bool($value)) {
        nest_fail('额度格式错误', 400);
    }
    $parsed = nest_quota_parse_num($value);
    if (!$parsed['ok']) {
        nest_fail('额度格式错误', 400);
    }
    return $parsed['value'];
}

function nest_relay_usage_key($value): string
{
    $raw = strtolower(trim((string)($value ?? '')));
    $compact = preg_replace('/\s+/u', '', $raw);
    $map = [
        'balance' => 'balance', '余额型' => 'balance',
        'token' => 'token', 'token额度型' => 'token',
        'percall' => 'percall', '按次型' => 'percall',
        'quota' => 'quota', '周期额度型' => 'quota', '订阅额度型' => 'quota',
        'credits' => 'credits', '积分型' => 'credits',
        'window' => 'window', '窗口型' => 'window',
        'ratelimit' => 'ratelimit', '包月限速型' => 'ratelimit',
        'trial' => 'trial', '兑换/试用型' => 'trial', '兑换试用型' => 'trial', '兑换型' => 'trial', '试用型' => 'trial',
        'custom' => 'custom', '自定义' => 'custom',
    ];
    return $map[$compact] ?? '';
}

function nest_sub_usage_key($value): string
{
    $compact = preg_replace('/\s+/u', '', strtolower(trim((string)($value ?? ''))));
    if ($compact === '') {
        return '';
    }
    if ($compact === 'window' || $compact === '窗口型' || $compact === '窗口') {
        return 'window';
    }
    if ($compact === 'quota' || $compact === '订阅额度型' || $compact === '订阅额度' || $compact === '周期额度型') {
        return 'quota';
    }
    if ($compact === 'balance' || $compact === 'prepaid' || $compact === '余额制' || $compact === '余额') {
        return 'balance';
    }
    return '';
}

/** 订阅额度型计量单位归一：requests / points / credits / tokens / money / custom */
function nest_usage_unit_key($value): string
{
    $raw = strtolower(trim((string)($value ?? '')));
    $compact = preg_replace('/\s+/u', '', $raw);
    $map = [
        'requests' => 'requests', 'request' => 'requests', '次' => 'requests', '次数' => 'requests', '按次' => 'requests',
        'points' => 'points', 'point' => 'points', '积分' => 'points',
        'credits' => 'credits', 'credit' => 'credits',
        'tokens' => 'tokens', 'token' => 'tokens',
        'money' => 'money', 'cny' => 'money', '金额' => 'money', '元' => 'money', '余额' => 'money',
        'custom' => 'custom', '自定义' => 'custom', '自定义单位' => 'custom',
    ];
    return $map[$compact] ?? '';
}

/** 订阅额度型重置周期归一：daily / weekly / monthly / billing_cycle */
function nest_usage_reset_cycle($value): string
{
    $compact = preg_replace('/\s+/u', '', strtolower(trim((string)($value ?? ''))));
    $map = [
        'daily' => 'daily', '每日' => 'daily', '每日重置' => 'daily',
        'weekly' => 'weekly', '每周' => 'weekly', '每周重置' => 'weekly',
        'monthly' => 'monthly', '每月' => 'monthly', '每月重置' => 'monthly',
        'billing_cycle' => 'billing_cycle', 'billingcycle' => 'billing_cycle', '随订阅周期' => 'billing_cycle', '随订阅周期重置' => 'billing_cycle', '订阅周期' => 'billing_cycle',
    ];
    return $map[$compact] ?? '';
}

/** 用量百分比（0–100，最多两位小数；空返回 null） */
function nest_usage_pct($value): ?float
{
    if ($value === null || $value === '') {
        return null;
    }
    if (is_array($value) || is_object($value) || is_bool($value) || !is_numeric($value)) {
        nest_fail('用量百分比格式错误', 400);
    }
    $n = (float)$value;
    if ($n < 0 || $n > 100) {
        nest_fail('用量百分比应在 0 到 100 之间', 400);
    }
    return round($n, 2);
}

/** 用量数值（非负，支持最多四位小数与 万 / 亿 写法；空返回 null） */
function nest_usage_number($value): ?float
{
    if ($value === null || $value === '') {
        return null;
    }
    if (is_array($value) || is_object($value) || is_bool($value)) {
        nest_fail('用量数值格式错误', 400);
    }
    $parsed = nest_quota_parse_num($value);
    if (!$parsed['ok']) {
        nest_fail('用量数值格式错误', 400);
    }
    if ($parsed['value'] !== null && $parsed['value'] < 0) {
        nest_fail('用量数值不能小于 0', 400);
    }
    return $parsed['value'];
}

/** 额度单位归一：CNY（余额）/ credits（积分）/ token（仅免费试用计量方式） */
function nest_quota_unit_key($value): string
{
    $raw = trim((string)($value ?? ''));
    $low = strtolower($raw);
    if ($low === 'credits' || $raw === '积分') {
        return 'credits';
    }
    if ($low === 'token') {
        return 'token';
    }
    return 'CNY';
}

/** 旧用量类型迁移到新计费体系（与前端 migrateRelayUsageFields 同口径） */
function nest_migrate_relay_fields(array $f): array
{
    $billing = (string)($f['billing'] ?? 'monthly');
    $key = (string)($f['usage_type'] ?? '');
    $paramA = (string)($f['usage_param_a'] ?? '');
    $paramB = (string)($f['usage_param_b'] ?? '');
    $note = (string)($f['quota_note'] ?? '');
    $unit = nest_quota_unit_key($f['quota_unit'] ?? '');
    $base = $f['quota_base'] ?? null;
    $price = $f['price'] ?? null;

    if ($key === 'credits') {
        $key = 'balance';
        $unit = 'credits';
        if ($base === null || $base === '') {
            $parsedBase = nest_quota_parse_num($paramA);
            if ($parsedBase['ok'] && $parsedBase['value'] !== null) {
                $base = $parsedBase['value'];
            } elseif ($paramA !== '') {
                $note = nest_join_note($note, '积分总量 ' . $paramA);
            }
        }
        if ($paramB !== '') {
            $note = nest_join_note($note, '重置周期 ' . $paramB);
        }
        $paramA = '';
        $paramB = '';
    } elseif ($key === 'window') {
        $key = 'quota';
        if ($paramB !== '') {
            $note = nest_join_note($note, '原每周窗额度 ' . $paramB);
        }
        $paramB = '5 小时窗 / 每周窗';
    } elseif ($key === 'ratelimit') {
        $bits = [];
        if ($paramA !== '') {
            $bits[] = '并发 ' . $paramA;
        }
        if ($paramB !== '') {
            $bits[] = 'RPM ' . $paramB;
        }
        $note = nest_join_note($note, '原包月限速型' . ($bits ? '：' . implode(' / ', $bits) : ''));
        $key = 'quota';
        $paramA = '不限量';
        $paramB = '随卡周期';
    } elseif ($key === 'custom') {
        $bits = [];
        if ($paramA !== '') {
            $bits[] = $paramA;
        }
        if ($paramB !== '') {
            $bits[] = $paramB;
        }
        $note = nest_join_note($note, '原自定义' . ($bits ? '：' . implode(' / ', $bits) : ''));
        $key = '';
        $paramA = '';
        $paramB = '';
    } elseif ($key === 'trial') {
        $freeQuota = $paramB;
        $freeExpire = $paramA;
        $billing = 'free';
        $price = null;
        $key = '';
        $paramA = $freeQuota;
        $paramB = $freeExpire;
    }

    if ($billing === 'free') {
        $key = '';
        /* 免费试用保留计量方式：按 Token / 站内积分 / 站内余额 */
        $unit = nest_quota_unit_key($unit);
    } elseif ($key === 'balance' || $key === 'percall') {
        if ($billing !== 'payg') {
            $billing = 'payg';
        }
    } elseif ($key === 'quota') {
        if (!in_array($billing, ['weekly', 'monthly', 'yearly'], true)) {
            $billing = 'monthly';
        }
    } elseif ($key === 'token') {
        if (!in_array($billing, ['payg', 'weekly', 'monthly', 'yearly'], true)) {
            $billing = 'payg';
        }
    } else {
        $key = '';
    }
    if ($billing !== 'free' && ($key !== 'balance' || $unit === 'token')) {
        $unit = 'CNY';
    }
    return [
        'billing' => $billing,
        'usage_type' => $key,
        'quota_unit' => $unit,
        'quota_base' => $base,
        'quota_note' => $note,
        'usage_param_a' => $paramA,
        'usage_param_b' => $paramB,
        'price' => $price,
    ];
}

function nest_enum($value, array $allowed, string $default): string
{
    $s = strtolower(nest_str($value, 32));
    return in_array($s, $allowed, true) ? $s : $default;
}

function nest_bool($value): bool
{
    if (is_bool($value)) {
        return $value;
    }
    if (is_int($value) || is_float($value)) {
        return (int)$value === 1;
    }
    if (is_string($value)) {
        return (bool)preg_match('/^(1|true|yes|y|on|是)$/i', trim($value));
    }
    return false;
}

function nest_now(): string
{
    return gmdate('Y-m-d\TH:i:s\Z');
}

/**
 * 校验并归一化一条记录（不含密钥处理）。
 * $in 为客户端提交的 JSON 对象。
 */
function nest_validate_record(array $in, ?array $existing = null): array
{
    $category = nest_enum($in['category'] ?? '', NEST_CATEGORIES, '');
    if ($category === '') {
        nest_fail('记录类型无效', 400);
    }
    $name = nest_str($in['name'] ?? '', 50);
    if ($name === '') {
        nest_fail('记录缺少名称', 400);
    }
    $billing = nest_enum($in['billing'] ?? '', NEST_BILLINGS, 'monthly');
    $isRelayRecord = $category === 'relay';
    if (!$isRelayRecord && in_array($billing, ['weekly', 'payg'], true)) {
        $billing = 'monthly'; /* 周付 / 按量仅适用于中转站 */
    }
    $price = $billing === 'free' ? null : nest_money($in['price'] ?? null);
    $currency = strtoupper(nest_str($in['currency'] ?? 'CNY', 8));
    if (!in_array($currency, NEST_CURRENCIES, true)) {
        $currency = 'CNY';
    }
    $isRelay = $category === 'relay';
    $id = nest_str($in['id'] ?? ($existing['id'] ?? ''), 80);
    if (!preg_match('/^[A-Za-z0-9_-]{1,80}$/', $id)) {
        $id = 'r' . bin2hex(random_bytes(8));
    }
    $createdAt = nest_date($in['createdAt'] ?? null) ?? ($existing['created_at'] ?? nest_now());

    /* 计费体系字段：中转站走新两层模型（付费方式由 billing 承载 + 额度形态 usageType）与旧值迁移 */
    $quotaBalance = null;
    $quotaNote = '';
    $quotaUnit = '';
    $quotaBase = null;
    $quotaUpdatedAt = null;
    $usageType = '';
    $usageParamA = '';
    $usageParamB = '';
    $usageUpdatedAt = null;
    $usageWin5Pct = null;
    $usageWeekPct = null;
    $usageUnit = '';
    $usageUnitLabel = '';
    $usageTotal = null;
    $usageUsed = null;
    $usageResetCycle = '';
    $addonBalance = null;
    $usageBalance = null;
    if ($isRelay) {
        $rawUsage = nest_relay_usage_key($in['usageType'] ?? ($existing['usage_type'] ?? ''));
        $rawUnit = array_key_exists('quotaUnit', $in) ? ($in['quotaUnit'] ?? '') : ($existing['quota_unit'] ?? '');
        $unitText = nest_quota_unit_key($rawUnit);
        $rawBase = array_key_exists('quotaBase', $in) ? ($in['quotaBase'] ?? null) : ($existing['quota_base'] ?? null);
        if ($rawBase === '') {
            $rawBase = null;
        }
        $migrated = nest_migrate_relay_fields([
            'billing' => $billing,
            'usage_type' => $rawUsage,
            'quota_unit' => $unitText,
            'quota_base' => $rawBase,
            'quota_note' => nest_str($in['quotaNote'] ?? ($existing['quota_note'] ?? ''), 80),
            'usage_param_a' => nest_str($in['usageParamA'] ?? '', 80),
            'usage_param_b' => nest_str($in['usageParamB'] ?? '', 80),
            'price' => $price,
        ]);
        $billing = $migrated['billing'];
        if ($billing === 'prepaid') {
            $billing = 'monthly';
        }
        $price = $migrated['price'];
        $usageType = in_array($migrated['usage_type'], NEST_RELAY_USAGE_TYPES, true) ? (string)$migrated['usage_type'] : '';
        $quotaUnit = in_array($migrated['quota_unit'], NEST_QUOTA_UNITS, true) ? (string)$migrated['quota_unit'] : 'CNY';
        $quotaBalance = nest_quota_number($in['quotaBalance'] ?? null);
        $quotaBase = nest_quota_number($migrated['quota_base']);
        $quotaNote = nest_str($migrated['quota_note'], 80);
        $usageParamA = nest_str($migrated['usage_param_a'], 80);
        $usageParamB = nest_str($migrated['usage_param_b'], 80);
        $updatedRaw = array_key_exists('quotaUpdatedAt', $in) ? $in['quotaUpdatedAt'] : ($existing['quota_updated_at'] ?? null);
        /* 免费试用同样支持更新额度（quotaBase / quotaUpdatedAt 保留） */
        $quotaUpdatedAt = nest_date($updatedRaw);
        if ($billing === 'free') {
            $price = null;
        }
    } else {
        if (in_array($billing, ['weekly', 'payg'], true)) {
            $billing = 'monthly';
        }
        $usageType = nest_sub_usage_key(array_key_exists('usageType', $in) ? ($in['usageType'] ?? '') : ($existing['usage_type'] ?? ''));
        if ($usageType === 'balance') {
            $billing = 'prepaid';
            $price = null;
        } elseif ($billing === 'prepaid') {
            $billing = 'monthly';
        }
        if ($billing === 'free') {
            $price = null;
        }
        $pick = static function (string $key, string $col) use ($in, $existing) {
            if (array_key_exists($key, $in)) {
                return $in[$key];
            }
            return $existing[$col] ?? null;
        };
        $usageUpdatedAt = nest_date($pick('usageUpdatedAt', 'usage_updated_at'));
        if ($usageType === 'window') {
            $usageWin5Pct = nest_usage_pct($pick('usageWin5Pct', 'usage_win5_pct'));
            $usageWeekPct = nest_usage_pct($pick('usageWeekPct', 'usage_week_pct'));
        } elseif ($usageType === 'quota') {
            $usageUnit = nest_usage_unit_key($pick('usageUnit', 'usage_unit')) ?: 'requests';
            $usageUnitLabel = $usageUnit === 'custom' ? nest_str($pick('usageUnitLabel', 'usage_unit_label'), 12) : '';
            $usageTotal = nest_usage_number($pick('usageTotal', 'usage_total'));
            $usageUsed = nest_usage_number($pick('usageUsed', 'usage_used'));
            $usageResetCycle = nest_usage_reset_cycle($pick('usageResetCycle', 'usage_reset_cycle')) ?: 'monthly';
            $addonBalance = nest_usage_number($pick('addonBalance', 'addon_balance'));
        } elseif ($usageType === 'balance') {
            $usageBalance = nest_usage_number($pick('usageBalance', 'usage_balance'));
        }
    }

    return [
        'id' => $id,
        'category' => $category,
        'name' => $name,
        'models' => json_encode(nest_models($in['models'] ?? []), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        'endpoint' => nest_url($in['endpoint'] ?? '', 400),
        'site' => $isRelay ? nest_url($in['site'] ?? '', 400) : '',
        'billing' => $billing,
        'price' => $price,
        'currency' => $currency,
        'pinned' => nest_bool($in['pinned'] ?? false) ? 1 : 0,
        'quota_balance' => $isRelay ? $quotaBalance : null,
        'quota_note' => $isRelay ? $quotaNote : '',
        'quota_unit' => $isRelay ? $quotaUnit : '',
        'quota_base' => $isRelay ? $quotaBase : null,
        'quota_updated_at' => $isRelay ? $quotaUpdatedAt : null,
        'usage_type' => $isRelay ? $usageType : nest_enum($usageType, NEST_SUBSCRIPTION_USAGE_TYPES, ''),
        'usage_param_a' => $isRelay ? $usageParamA : '',
        'usage_param_b' => $isRelay ? $usageParamB : '',
        'usage_updated_at' => $isRelay ? null : $usageUpdatedAt,
        'usage_win5_pct' => $isRelay ? null : $usageWin5Pct,
        'usage_week_pct' => $isRelay ? null : $usageWeekPct,
        'usage_unit' => $isRelay ? '' : $usageUnit,
        'usage_unit_label' => $isRelay ? '' : $usageUnitLabel,
        'usage_total' => $isRelay ? null : $usageTotal,
        'usage_used' => $isRelay ? null : $usageUsed,
        'usage_reset_cycle' => $isRelay ? '' : $usageResetCycle,
        'addon_balance' => $isRelay ? null : $addonBalance,
        'usage_balance' => $isRelay ? null : $usageBalance,
        'source_group' => $isRelay ? nest_enum($in['sourceGroup'] ?? '', NEST_SOURCE_GROUPS, '') : '',
        'favicon_url' => $isRelay ? nest_url($in['faviconUrl'] ?? '', 400) : '',
        'protocol' => $isRelay ? nest_enum($in['protocol'] ?? '', NEST_PROTOCOLS, '') : '',
        'models_fetched_at' => $isRelay ? nest_date($in['modelsFetchedAt'] ?? null) : null,
        'official_service' => $isRelay ? '' : nest_str($in['officialService'] ?? '', 64),
        'official_plan' => $isRelay ? '' : nest_str($in['officialPlan'] ?? '', 64),
        'recharges' => json_encode(nest_recharges($in['recharges'] ?? []), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        'tags' => json_encode(nest_tags($in['tags'] ?? []), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        'next_date' => nest_date($in['nextDate'] ?? null),
        'status' => nest_enum($in['status'] ?? '', NEST_STATUSES, 'testing'),
        'note' => nest_str($in['note'] ?? '', 200),
        'sample' => nest_bool($in['sample'] ?? false) ? 1 : 0,
        'created_at' => $createdAt,
        'updated_at' => nest_now(),
    ];
}

function nest_decode_recharges($raw): array
{
    if (!is_string($raw) || $raw === '') {
        return [];
    }
    $list = json_decode($raw, true);
    if (!is_array($list)) {
        return [];
    }
    $out = [];
    foreach ($list as $item) {
        if (!is_array($item)) {
            continue;
        }
        $out[] = [
            'id' => (string)($item['id'] ?? ''),
            'date' => isset($item['date']) && $item['date'] !== null ? (string)$item['date'] : null,
            'amount' => isset($item['amount']) ? (float)$item['amount'] : 0.0,
            'note' => (string)($item['note'] ?? ''),
        ];
    }
    return $out;
}

function nest_row_to_record(array $row): array
{
    $models = json_decode((string)$row['models'], true);
    $rec = [
        'id' => (string)$row['id'],
        'category' => (string)$row['category'],
        'name' => (string)$row['name'],
        'models' => is_array($models) ? array_values($models) : [],
        'endpoint' => (string)$row['endpoint'],
        'site' => (string)$row['site'],
        'hasKey' => ((string)$row['api_key_enc']) !== '',
        'keyMask' => (string)$row['api_key_mask'],
        'billing' => (string)$row['billing'],
        'price' => $row['price'] === null ? null : (float)$row['price'],
        'currency' => (string)$row['currency'],
        'pinned' => (bool)$row['pinned'],
        'quotaBalance' => $row['quota_balance'] === null ? null : (float)$row['quota_balance'],
        'quotaNote' => (string)$row['quota_note'],
        'quotaUnit' => (string)($row['quota_unit'] ?? 'CNY'),
        'quotaBase' => isset($row['quota_base']) && $row['quota_base'] !== null ? (float)$row['quota_base'] : null,
        'quotaUpdatedAt' => isset($row['quota_updated_at']) && $row['quota_updated_at'] !== null ? (string)$row['quota_updated_at'] : null,
        'usageType' => (string)($row['usage_type'] ?? ''),
        'usageParamA' => (string)($row['usage_param_a'] ?? ''),
        'usageParamB' => (string)($row['usage_param_b'] ?? ''),
        'usageUpdatedAt' => isset($row['usage_updated_at']) && $row['usage_updated_at'] !== null && $row['usage_updated_at'] !== '' ? (string)$row['usage_updated_at'] : null,
        'usageWin5Pct' => isset($row['usage_win5_pct']) && $row['usage_win5_pct'] !== null ? (float)$row['usage_win5_pct'] : null,
        'usageWeekPct' => isset($row['usage_week_pct']) && $row['usage_week_pct'] !== null ? (float)$row['usage_week_pct'] : null,
        'usageUnit' => (string)($row['usage_unit'] ?? ''),
        'usageUnitLabel' => (string)($row['usage_unit_label'] ?? ''),
        'usageTotal' => isset($row['usage_total']) && $row['usage_total'] !== null ? (float)$row['usage_total'] : null,
        'usageUsed' => isset($row['usage_used']) && $row['usage_used'] !== null ? (float)$row['usage_used'] : null,
        'usageResetCycle' => (string)($row['usage_reset_cycle'] ?? ''),
        'addonBalance' => isset($row['addon_balance']) && $row['addon_balance'] !== null ? (float)$row['addon_balance'] : null,
        'usageBalance' => isset($row['usage_balance']) && $row['usage_balance'] !== null ? (float)$row['usage_balance'] : null,
        'sourceGroup' => (string)($row['source_group'] ?? ''),
        'faviconUrl' => (string)($row['favicon_url'] ?? ''),
        'protocol' => (string)($row['protocol'] ?? ''),
        'modelsFetchedAt' => isset($row['models_fetched_at']) && $row['models_fetched_at'] !== null ? (string)$row['models_fetched_at'] : null,
        'officialService' => (string)$row['official_service'],
        'officialPlan' => (string)$row['official_plan'],
        'recharges' => nest_decode_recharges($row['recharges'] ?? null),
        'tags' => nest_decode_tags($row['tags'] ?? null),
        'probeStatus' => (string)($row['probe_status'] ?? ''),
        'probeHttp' => isset($row['probe_http']) && $row['probe_http'] !== null ? (int)$row['probe_http'] : null,
        'probeLatencyMs' => isset($row['probe_latency_ms']) && $row['probe_latency_ms'] !== null ? (int)$row['probe_latency_ms'] : null,
        'probeProtocol' => (string)($row['probe_protocol'] ?? ''),
        'probeModels' => isset($row['probe_models']) && $row['probe_models'] !== null ? (int)$row['probe_models'] : null,
        'probeMessage' => (string)($row['probe_message'] ?? ''),
        'probeTestedAt' => isset($row['probe_tested_at']) && $row['probe_tested_at'] !== null ? (string)$row['probe_tested_at'] : null,
        'nextDate' => $row['next_date'] === null ? null : (string)$row['next_date'],
        'status' => (string)$row['status'],
        'note' => (string)$row['note'],
        'sample' => (bool)$row['sample'],
        'createdAt' => (string)$row['created_at'],
        'updatedAt' => (string)$row['updated_at'],
    ];
    if ($rec['category'] === 'relay') {
        $migrated = nest_migrate_relay_fields([
            'billing' => $rec['billing'],
            'usage_type' => nest_relay_usage_key($rec['usageType']),
            'quota_unit' => $rec['quotaUnit'],
            'quota_base' => $rec['quotaBase'],
            'quota_note' => $rec['quotaNote'],
            'usage_param_a' => $rec['usageParamA'],
            'usage_param_b' => $rec['usageParamB'],
            'price' => $rec['price'],
        ]);
        $rec['billing'] = $migrated['billing'];
        $rec['price'] = $migrated['price'];
        $rec['usageType'] = $migrated['usage_type'];
        $rec['quotaUnit'] = $migrated['quota_unit'];
        $rec['quotaBase'] = $migrated['quota_base'] === null ? null : (float)$migrated['quota_base'];
        $rec['quotaNote'] = $migrated['quota_note'];
        $rec['usageParamA'] = $migrated['usage_param_a'];
        $rec['usageParamB'] = $migrated['usage_param_b'];
    } else {
        $rec['usageType'] = nest_sub_usage_key($rec['usageType']);
        $rec['quotaBase'] = null;
        $rec['quotaUnit'] = '';
        $rec['quotaUpdatedAt'] = null;
        if ($rec['usageType'] === 'balance') {
            $rec['billing'] = 'prepaid';
            $rec['price'] = null;
        } elseif ($rec['billing'] === 'prepaid') {
            $rec['billing'] = 'monthly';
        }
    }
    if ($rec['category'] === 'relay') {
        $rec['usageUpdatedAt'] = null;
        $rec['usageWin5Pct'] = null;
        $rec['usageWeekPct'] = null;
        $rec['usageUnit'] = '';
        $rec['usageUnitLabel'] = '';
        $rec['usageTotal'] = null;
        $rec['usageUsed'] = null;
        $rec['usageResetCycle'] = '';
        $rec['addonBalance'] = null;
        $rec['usageBalance'] = null;
    }
    return $rec;
}

function nest_insert_record(PDO $pdo, array $data, string $enc, string $mask): void
{
    $sql = 'INSERT INTO records (id, category, name, models, endpoint, site, api_key_enc, api_key_mask, billing, price, currency, pinned, quota_balance, quota_note, quota_unit, quota_base, quota_updated_at, usage_type, usage_param_a, usage_param_b, usage_updated_at, usage_win5_pct, usage_week_pct, usage_unit, usage_unit_label, usage_total, usage_used, usage_reset_cycle, addon_balance, usage_balance, source_group, favicon_url, protocol, models_fetched_at, official_service, official_plan, recharges, tags, next_date, status, note, sample, created_at, updated_at)
            VALUES (:id, :category, :name, :models, :endpoint, :site, :api_key_enc, :api_key_mask, :billing, :price, :currency, :pinned, :quota_balance, :quota_note, :quota_unit, :quota_base, :quota_updated_at, :usage_type, :usage_param_a, :usage_param_b, :usage_updated_at, :usage_win5_pct, :usage_week_pct, :usage_unit, :usage_unit_label, :usage_total, :usage_used, :usage_reset_cycle, :addon_balance, :usage_balance, :source_group, :favicon_url, :protocol, :models_fetched_at, :official_service, :official_plan, :recharges, :tags, :next_date, :status, :note, :sample, :created_at, :updated_at)';
    $stmt = $pdo->prepare($sql);
    $stmt->execute($data + ['api_key_enc' => $enc, 'api_key_mask' => $mask]);
}

function nest_update_record(PDO $pdo, array $data, ?string $enc, ?string $mask): void
{
    $fields = ['category', 'name', 'models', 'endpoint', 'site', 'billing', 'price', 'currency', 'pinned',
        'quota_balance', 'quota_note', 'quota_unit', 'quota_base', 'quota_updated_at', 'usage_type', 'usage_param_a', 'usage_param_b',
        'usage_updated_at', 'usage_win5_pct', 'usage_week_pct', 'usage_unit', 'usage_unit_label', 'usage_total', 'usage_used', 'usage_reset_cycle', 'addon_balance', 'usage_balance', 'source_group',
        'favicon_url', 'protocol', 'models_fetched_at',
        'official_service', 'official_plan', 'recharges', 'tags', 'next_date', 'status', 'note', 'sample', 'created_at', 'updated_at'];
    $set = [];
    $params = [];
    foreach ($fields as $field) {
        $set[] = $field . ' = :' . $field;
        $params[$field] = $data[$field];
    }
    if ($enc !== null) {
        $set[] = 'api_key_enc = :api_key_enc';
        $set[] = 'api_key_mask = :api_key_mask';
        $params['api_key_enc'] = $enc;
        $params['api_key_mask'] = $mask;
    }
    $params['where_id'] = $data['id'];
    $stmt = $pdo->prepare('UPDATE records SET ' . implode(', ', $set) . ' WHERE id = :where_id');
    $stmt->execute($params);
}

function nest_fetch_record(PDO $pdo, string $id): ?array
{
    $stmt = $pdo->prepare('SELECT * FROM records WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    return $row ? $row : null;
}

/** 清空某条记录的最近一次接通测试结果（地址或密钥变更后旧结果失效） */
function nest_clear_probe_result(PDO $pdo, string $id): void
{
    $stmt = $pdo->prepare("UPDATE records SET probe_status = '', probe_http = NULL, probe_latency_ms = NULL, probe_protocol = '', probe_models = NULL, probe_message = '', probe_tested_at = NULL WHERE id = ?");
    $stmt->execute([$id]);
}

/* =========================================================
   模型目录解析（models.php 与 probe.php 共用）
   ========================================================= */
/** 把用户填写的接入地址归一化为「以 /v1 结尾的 base」 */
function nest_models_base(string $endpoint): string
{
    $u = rtrim(trim($endpoint), '/');
    if ($u === '') {
        return '';
    }
    $suffixes = ['/chat/completions', '/messages', '/responses', '/models', '/completions', '/embeddings'];
    foreach ($suffixes as $suffix) {
        if (substr($u, -strlen($suffix)) === $suffix) {
            $u = substr($u, 0, -strlen($suffix));
            break;
        }
    }
    $path = (string)(parse_url($u, PHP_URL_PATH) ?: '');
    if (!preg_match('~/v\d+(beta\d*)?$~i', $path)) {
        $u .= '/v1'; /* 保留已有路径前缀，只补 /v1 */
    }
    return $u;
}

/** 解析 OpenAI / Anthropic / Gemini 三种返回结构；结构对不上返回 null */
function nest_parse_models($json): ?array
{
    if (!is_array($json)) {
        return null;
    }
    $ids = [];
    if (isset($json['data']) && is_array($json['data'])) {
        foreach ($json['data'] as $item) {
            if (is_array($item) && isset($item['id'])) {
                $ids[] = (string)$item['id'];
            } elseif (is_string($item)) {
                $ids[] = $item;
            }
        }
    } elseif (isset($json['models']) && is_array($json['models'])) {
        foreach ($json['models'] as $item) {
            if (is_array($item) && isset($item['name'])) {
                $ids[] = preg_replace('~^models/~', '', (string)$item['name']);
            } elseif (is_string($item)) {
                $ids[] = preg_replace('~^models/~', '', $item);
            }
        }
    } else {
        return null;
    }
    $clean = [];
    foreach ($ids as $id) {
        $id = trim((string)$id);
        if ($id !== '' && !in_array($id, $clean, true)) {
            $clean[] = $id;
        }
    }
    sort($clean, SORT_NATURAL | SORT_FLAG_CASE);
    return $clean;
}

/* =========================================================
   出站 HTTP（favicon 抓取 / 模型列表获取）
   仅允许公网地址，逐跳校验重定向，避免 SSRF。
   ========================================================= */
function nest_is_public_ip(string $ip): bool
{
    return (bool)filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE);
}

function nest_host_is_public(string $host): bool
{
    $host = trim($host, '[]');
    if ($host === '') {
        return false;
    }
    $cfg = nest_config();
    if (!empty($cfg['allow_private_fetch'])) {
        return true; /* 仅本地调试使用：允许抓取内网地址，生产环境务必保持 false */
    }
    if (filter_var($host, FILTER_VALIDATE_IP)) {
        return nest_is_public_ip($host);
    }
    $ips = [];
    $a = @gethostbynamel($host);
    if (is_array($a)) {
        $ips = array_merge($ips, $a);
    }
    if (function_exists('dns_get_record')) {
        $rec = @dns_get_record($host, DNS_AAAA);
        if (is_array($rec)) {
            foreach ($rec as $row) {
                if (!empty($row['ipv6'])) {
                    $ips[] = (string)$row['ipv6'];
                }
            }
        }
    }
    if (!$ips) {
        return false;
    }
    foreach ($ips as $ip) {
        if (!nest_is_public_ip((string)$ip)) {
            return false;
        }
    }
    return true;
}

/** 把相对地址解析为绝对地址 */
function nest_resolve_url(string $base, string $rel): string
{
    $rel = trim($rel);
    if ($rel === '') {
        return '';
    }
    if (preg_match('~^[a-z][a-z0-9+.\-]*://~i', $rel)) {
        return $rel;
    }
    $b = parse_url($base);
    if (!$b || empty($b['scheme']) || empty($b['host'])) {
        return '';
    }
    $origin = $b['scheme'] . '://' . $b['host'] . (isset($b['port']) ? ':' . $b['port'] : '');
    if (strpos($rel, '//') === 0) {
        return $b['scheme'] . ':' . $rel;
    }
    if (strpos($rel, '/') === 0) {
        return $origin . $rel;
    }
    $path = isset($b['path']) ? (string)$b['path'] : '/';
    $dir = substr($path, 0, (int)strrpos($path, '/') + 1);
    if ($dir === '') {
        $dir = '/';
    }
    return $origin . $dir . $rel;
}

function nest_curl_once(string $url, array $headers, int $timeout, int $maxBytes): array
{
    if (!function_exists('curl_init')) {
        throw new RuntimeException('服务器未启用 curl 扩展');
    }
    $ch = curl_init();
    $respHeaders = [];
    $body = '';
    $overflow = false;
    curl_setopt_array($ch, [
        CURLOPT_URL => $url,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_ENCODING => '',
        CURLOPT_USERAGENT => 'NestLedger/1.0 (+server-side fetcher)',
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$respHeaders) {
            $len = strlen($line);
            $parts = explode(':', $line, 2);
            if (count($parts) === 2) {
                $respHeaders[strtolower(trim($parts[0]))] = trim($parts[1]);
            }
            return $len;
        },
        CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$body, $maxBytes, &$overflow) {
            if (strlen($body) + strlen($chunk) > $maxBytes) {
                $overflow = true;
                return 0; /* 超出上限，中止传输 */
            }
            $body .= $chunk;
            return strlen($chunk);
        },
    ]);
    $ok = curl_exec($ch);
    $errno = curl_errno($ch);
    $error = curl_error($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $ctype = (string)curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
    curl_close($ch);
    if ($ok === false && $errno !== 0 && !$overflow) {
        throw new RuntimeException($error !== '' ? $error : ('curl 错误 ' . $errno));
    }
    return [
        'status' => $status,
        'body' => $body,
        'content_type' => $ctype,
        'headers' => $respHeaders,
        'overflow' => $overflow,
    ];
}

/**
 * GET 公网地址；逐跳校验重定向（最多 3 次）。
 * 返回 status / body / content_type / headers / url。
 */
function nest_http_get(string $url, array $headers = [], int $timeout = 10, int $maxBytes = 524288): array
{
    $current = $url;
    for ($hop = 0; $hop <= 3; $hop++) {
        $parts = parse_url($current);
        if (!$parts || empty($parts['host']) || !in_array(strtolower((string)($parts['scheme'] ?? '')), ['http', 'https'], true)) {
            throw new RuntimeException('地址无效');
        }
        if (!nest_host_is_public((string)$parts['host'])) {
            throw new RuntimeException('目标不在公网（内网或无法解析），已拒绝访问');
        }
        $res = nest_curl_once($current, $headers, $timeout, $maxBytes);
        $status = (int)$res['status'];
        if (in_array($status, [301, 302, 303, 307, 308], true) && !empty($res['headers']['location'])) {
            $next = nest_resolve_url($current, (string)$res['headers']['location']);
            if ($next === '') {
                throw new RuntimeException('重定向地址无效');
            }
            $current = $next;
            continue;
        }
        $res['url'] = $current;
        return $res;
    }
    throw new RuntimeException('重定向次数过多');
}

/* =========================================================
   全局异常兜底
   ========================================================= */
set_exception_handler(function (Throwable $e) {
    error_log('[nest] unhandled: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) {
        nest_fail('服务器内部错误，请稍后重试', 500, ['code' => 'server_error']);
    }
});
