<?php
/**
 * Nest台账 · 安装向导（自包含单文件）
 *
 * 四步：1 环境检查 → 2 数据库（建空库、导入 schema.sql）→ 3 管理员（写 config.php + install.lock）→ 4 完成。
 * 自包含：不加载站点内任何其他 PHP 文件，缺失 config.php 时也能完整运行。
 * 门禁顺序：install.lock（403）→ NEST_CONFIG / 已有真实配置（403）→ install.token 存在性（无则 404 + 一行纯文本指引）→ 开启会话。
 * 安装完成后请删除服务器上的 install/ 目录与站点根的 install.token。
 */

declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);
@ini_set('expose_php', '0');
if (function_exists('header_remove')) {
    @header_remove('X-Powered-By');
}

$ROOT = dirname(__DIR__);
$TOKEN_FILE = $ROOT . '/install.token';
$LOCK_FILE = $ROOT . '/install.lock';
$CONFIG_FILE = $ROOT . '/config.php';
$SCHEMA_FILE = $ROOT . '/schema.sql';

/* =========================================================
   基础辅助（不依赖会话）
   ========================================================= */
function ni_h($value): string
{
    return htmlspecialchars((string)$value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** token 门禁失败：404 + 一行纯文本指引，不启会话、不含路径 / 版本 / 配置信息 */
function ni_not_found(): void
{
    if (!headers_sent()) {
        http_response_code(404);
        if (function_exists('header_remove')) {
            @header_remove('X-Powered-By');
        }
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Robots-Tag: noindex');
    }
    echo "请先在站点根目录（与 index.html 同级）新建 install.token，内容任意非空，权限 600，保存后刷新本页。\n";
    exit;
}

/** 403 极简拒绝页：只含固定文案，不含路径、版本、配置信息 */
function ni_deny(string $title, string $message): void
{
    if (!headers_sent()) {
        http_response_code(403);
        if (function_exists('header_remove')) {
            @header_remove('X-Powered-By');
        }
        header('Content-Type: text/html; charset=utf-8');
        header('X-Frame-Options: DENY');
        header('X-Content-Type-Options: nosniff');
        header('X-Robots-Tag: noindex');
        header('Cache-Control: no-store');
        header('Referrer-Policy: no-referrer');
    }
    echo '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<title>' . ni_h($title) . '</title><style>'
        . 'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F4F6F9;color:#1A1C1E;font:15px/1.7 system-ui,-apple-system,"Segoe UI",sans-serif}'
        . '.box{width:min(440px,90vw);padding:26px 24px;border:1px solid #E1E6EE;border-radius:14px;background:#FFFFFF}'
        . 'h1{margin:0 0 8px;font-size:18px;color:#1C6B66}p{margin:0;color:#4A5058;font-size:13.5px}'
        . '</style></head><body><div class="box"><h1>' . ni_h($title) . '</h1><p>' . ni_h($message) . '</p></div></body></html>';
    exit;
}

/* =========================================================
   入口门禁（顺序即安全语义）
   ========================================================= */
/* 1) install.lock 存在 → 403 已安装（先判已安装态，再判 token） */
if (is_file($LOCK_FILE)) {
    ni_deny('安装向导已锁定', '已安装，如需重装请删除 install/、install.lock、config.php 并清空数据库。');
}

/* 2) 真实 config 拒绝：NEST_CONFIG 环境变量非空 → 403 */
$niEnvConfig = getenv('NEST_CONFIG');
if (is_string($niEnvConfig) && trim($niEnvConfig) !== '') {
    ni_deny('安装向导不可用', '检测到 NEST_CONFIG 环境变量已指定配置文件，安装向导不可用。');
}
/* 3) 站点根 config.php 或站点根上一级 nest.config.php 存在且不含 CHANGE_ME → 已有真实配置，403 */
foreach ([$CONFIG_FILE, dirname($ROOT) . '/nest.config.php'] as $niCfgPath) {
    if (!is_file($niCfgPath)) {
        continue;
    }
    $niCfgRaw = @file_get_contents($niCfgPath);
    if ($niCfgRaw === false || strpos($niCfgRaw, 'CHANGE_ME') === false) {
        ni_deny('安装向导不可用', '检测到已有真实配置，安装向导已拒绝继续。');
    }
}

/* 4) install.token 只作存在性门禁：不存在 / 不可读 / 空白 → 404 + 一行纯文本指引 */
if (!is_file($TOKEN_FILE) || !is_readable($TOKEN_FILE)) {
    ni_not_found();
}
$niTokenRaw = @file_get_contents($TOKEN_FILE);
if ($niTokenRaw === false || trim($niTokenRaw) === '') {
    ni_not_found();
}

/* 5) 通过门禁后才开启独立安装会话 */
$niHttps = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
    || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && (string)$_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https');
if (session_status() !== PHP_SESSION_ACTIVE) {
    session_name('nest_install_sid');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'domain' => '',
        'secure' => $niHttps,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

/* =========================================================
   响应头 / CSRF / 表单辅助
   ========================================================= */
function ni_headers(): void
{
    if (headers_sent()) {
        return;
    }
    header('X-Frame-Options: DENY');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex');
    header('Cache-Control: no-store');
    header('Referrer-Policy: no-referrer');
    header('Content-Type: text/html; charset=utf-8');
}

function ni_csrf_token(): string
{
    if (empty($_SESSION['csrf']) || !is_string($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf'];
}

function ni_csrf_check(): void
{
    $sent = $_POST['csrf'] ?? '';
    $known = $_SESSION['csrf'] ?? '';
    if (!is_string($sent) || !is_string($known) || $known === '' || !hash_equals($known, $sent)) {
        if (!headers_sent()) {
            http_response_code(400);
            header('Content-Type: text/plain; charset=utf-8');
            header('Cache-Control: no-store');
        }
        echo '会话校验失败，请刷新页面后重试。';
        exit;
    }
}

function ni_post_str(string $key, string $default = ''): string
{
    return isset($_POST[$key]) && is_string($_POST[$key]) ? trim($_POST[$key]) : $default;
}

function ni_post_raw(string $key): string
{
    return isset($_POST[$key]) && is_string($_POST[$key]) ? $_POST[$key] : '';
}

function ni_redirect(string $url): void
{
    if (!headers_sent()) {
        header('Cache-Control: no-store');
        header('Location: ' . $url);
    }
    exit;
}

function ni_now(): string
{
    return gmdate('Y-m-d\TH:i:s\Z');
}

/** 当前请求推导的站点根地址（scheme://host[:port][/subpath]，支持子目录部署） */
function ni_default_site_url(): string
{
    $https = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
        || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && (string)$_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https');
    $host = trim((string)($_SERVER['HTTP_HOST'] ?? ''));
    if ($host === '') {
        return '';
    }
    $script = str_replace('\\', '/', (string)($_SERVER['SCRIPT_NAME'] ?? ''));
    $base = rtrim(str_replace('\\', '/', dirname(dirname($script))), '/');
    if ($base === '/' || $base === '.') {
        $base = '';
    }
    if ($base !== '' && preg_match('#^(/[A-Za-z0-9._~\-]+)+$#', $base) !== 1) {
        $base = '';
    }
    return ($https ? 'https://' : 'http://') . $host . $base;
}

/** site_url 白名单：与 api/notify-core.php 的 nest_notify_site_url_ok() 口径一致（允许子目录前缀与尾斜杠） */
function ni_site_url_ok(string $url): bool
{
    if (preg_match('/^https?:\/\/(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.\-]+)(:[0-9]{1,5})?((?:\/[A-Za-z0-9._~\-]+)*\/?)?$/', $url) !== 1) {
        return false;
    }
    $path = (string)parse_url($url, PHP_URL_PATH);
    if ($path !== '' && $path !== '/') {
        foreach (explode('/', trim($path, '/')) as $seg) {
            if ($seg === '.' || $seg === '..') {
                return false;
            }
        }
    }
    return true;
}

/* =========================================================
   数据库 / 建表 / 写配置
   ========================================================= */
function ni_db_connect(array $db): PDO
{
    $dsn = 'mysql:host=' . (string)$db['host'] . ';port=' . (int)$db['port']
        . ';dbname=' . (string)$db['name'] . ';charset=utf8mb4';
    return new PDO($dsn, (string)$db['user'], (string)$db['pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
}

function ni_import_schema(PDO $pdo, string $schemaFile): void
{
    $sql = @file_get_contents($schemaFile);
    if ($sql === false) {
        throw new RuntimeException('无法读取 schema.sql，请确认文件存在于站点根目录。');
    }
    $sql = preg_replace('/^\s*--.*$/m', '', $sql);
    $sql = preg_replace('#/\*.*?\*/#s', '', (string)$sql);
    $parts = explode(';', (string)$sql);
    foreach ($parts as $statement) {
        $statement = trim($statement);
        if ($statement !== '') {
            $pdo->exec($statement);
        }
    }
}

/** 原子写 config.php：临时文件以 .php 结尾、LOCK_EX、chmod 0640、rename 覆盖、写后自检；绝不回显密钥 */
function ni_write_config(string $root, array $db, string $siteUrl): void
{
    $secret = bin2hex(random_bytes(32));
    $config = [
        'db' => [
            'driver' => 'mysql',
            'host' => (string)$db['host'],
            'port' => (int)$db['port'],
            'name' => (string)$db['name'],
            'user' => (string)$db['user'],
            'pass' => (string)$db['pass'],
            'charset' => 'utf8mb4',
        ],
        'app_secret' => $secret,
        'session_name' => 'nest_sid',
        'session_idle' => 7200,
        'login_max_attempts' => 5,
        'login_max_user_attempts' => 5,
        'login_window' => 900,
        'reauth_window' => 600,
        'trust_proxy' => false,
        'allow_private_fetch' => false,
        'site_url' => $siteUrl,
    ];
    $php = "<?php\nreturn " . var_export($config, true) . ";\n";
    $tmp = $root . '/config.' . bin2hex(random_bytes(8)) . '.php';
    $bytes = @file_put_contents($tmp, $php, LOCK_EX);
    if ($bytes === false) {
        throw new RuntimeException('配置写入失败，请检查站点根目录权限。');
    }
    @chmod($tmp, 0640);
    if (!@rename($tmp, $root . '/config.php')) {
        @unlink($tmp);
        throw new RuntimeException('配置写入失败，请检查站点根目录权限。');
    }
    try {
        $check = include $root . '/config.php';
    } catch (Throwable $e) {
        $check = null;
    }
    if (!is_array($check) || !isset($check['db']) || !isset($check['app_secret']) || !isset($check['site_url'])) {
        /* 自检失败回滚：删除本次刚 rename 落盘的 config.php（此时尚未写 install.lock），避免重试被「已有真实配置」门禁挡住 */
        @unlink($root . '/config.php');
        throw new RuntimeException('配置写入后自检失败，请手动检查站点根目录的 config.php。已回滚残留的 config.php，请检查目录权限后重试。');
    }
}

function ni_install_lock(string $lockFile): void
{
    $bytes = @file_put_contents($lockFile, ni_now() . "\n", LOCK_EX);
    if ($bytes === false) {
        throw new RuntimeException('写入 install.lock 失败，请检查站点根目录权限。');
    }
    @chmod($lockFile, 0644);
}

/* =========================================================
   页面骨架
   ========================================================= */
function ni_page(string $title, string $bodyHtml, int $step): void
{
    ni_headers();
    $steps = ['环境检查', '数据库', '管理员', '完成'];
    $nav = '';
    foreach ($steps as $i => $label) {
        $n = $i + 1;
        $cls = $n === $step ? 'step cur' : ($n < $step ? 'step done' : 'step');
        $nav .= '<li class="' . $cls . '"><span class="num">' . $n . '</span><span>' . ni_h($label) . '</span></li>';
    }
    echo '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<title>' . ni_h($title) . ' · Nest 台账</title><style>'
        . '*{box-sizing:border-box}'
        . 'body{margin:0;min-height:100vh;background:#F4F6F9;color:#1A1C1E;font:15px/1.7 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}'
        . '.wrap{width:min(820px,94vw);margin:0 auto;padding:34px 0 28px}'
        . '.brand{display:flex;align-items:baseline;gap:10px;margin-bottom:18px}'
        . '.brand b{font-size:18px;letter-spacing:.2px;color:#1C6B66}'
        . '.brand span{font-size:12.5px;color:#6B7280}'
        . '.card{background:#FFFFFF;border:1px solid #E1E6EE;border-radius:14px;padding:26px 26px 22px}'
        . '.steps{display:flex;list-style:none;margin:0 0 20px;padding:0;gap:8px;flex-wrap:wrap}'
        . '.step{display:flex;align-items:center;gap:7px;flex:1 1 150px;padding:8px 10px;border:1px solid #E1E6EE;border-radius:10px;font-size:13px;color:#6B7280;background:#FAFBFD}'
        . '.step .num{width:21px;height:21px;border-radius:50%;display:grid;place-items:center;font-size:12px;background:#E8ECF2;color:#4A5058}'
        . '.step.cur{border-color:#1C6B66;color:#1C6B66;background:#F1F8F7}'
        . '.step.cur .num{background:#1C6B66;color:#FFFFFF}'
        . '.step.done{border-color:#B9D8D4;color:#3F7C77}'
        . '.step.done .num{background:#D8ECEA;color:#1C6B66}'
        . 'h1{margin:0 0 8px;font-size:20px}'
        . 'h2{margin:22px 0 8px;font-size:15px;color:#1A1C1E}'
        . 'p{margin:0 0 12px;color:#4A5058;font-size:13.5px}'
        . '.lead{color:#6B7280;font-size:13px}'
        . '.errors{margin:0 0 16px;padding:10px 12px 10px 30px;border:1px solid #F0C4B8;border-radius:10px;background:#FDF1ED;color:#9E3B24;font-size:13px}'
        . '.errors li{margin:2px 0}'
        . 'table.checks{width:100%;border-collapse:collapse;margin:8px 0 18px;font-size:13.5px}'
        . 'table.checks td{padding:9px 10px;border-bottom:1px solid #EEF1F6;vertical-align:top}'
        . 'table.checks td:last-child{text-align:right;white-space:normal;word-break:break-word;font-size:12.5px;line-height:1.55;width:62%}'
        . '.ok{color:#1C6B66}.bad{color:#C0422A}.hint{color:#8A6A14}'
        . '.note{font-size:12.5px;color:#6B7280}'
        . 'label{display:block;margin:14px 0 6px;font-size:13px;font-weight:600}'
        . 'input[type=text],input[type=password],input[type=url]{width:100%;height:40px;padding:0 12px;border:1px solid #D5DBE4;border-radius:9px;background:#FFFFFF;color:#1A1C1E;font:inherit}'
        . 'input:focus{outline:2px solid #BFDCD9;outline-offset:1px;border-color:#1C6B66}'
        . '.row{display:flex;gap:14px;flex-wrap:wrap}.row>div{flex:1 1 200px}'
        . '.actions{display:flex;align-items:center;gap:12px;margin-top:22px;flex-wrap:wrap}'
        . 'button,.btn{display:inline-flex;align-items:center;justify-content:center;height:40px;padding:0 18px;border:0;border-radius:10px;background:#1C6B66;color:#FFFFFF;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}'
        . '.btn.ghost{background:#FFFFFF;color:#1C6B66;border:1px solid #C9D6D4}'
        . '.code{margin:6px 0 14px;padding:12px 14px;border:1px solid #E1E6EE;border-radius:10px;background:#FAFBFD;color:#1A1C1E;font:12.5px/1.65 ui-monospace,Consolas,"Courier New",monospace;white-space:pre-wrap;word-break:break-all}'
        . 'code{font-family:ui-monospace,Consolas,"Courier New",monospace;font-size:12.5px}'
        . 'ol.steps-list{margin:6px 0 14px;padding-left:22px;color:#4A5058;font-size:13.5px}'
        . 'ol.steps-list li{margin:4px 0}'
        . 'strong.warn{color:#C0422A}'
        . 'footer{margin-top:16px;font-size:12px;color:#7A828D;text-align:center}'
        . '</style></head><body><div class="wrap">'
        . '<div class="brand"><b>Nest 台账 · 安装</b><span>官方订阅与 API 中转站台账</span></div>'
        . '<div class="card">'
        . '<ol class="steps">' . $nav . '</ol>'
        . $bodyHtml
        . '</div>'
        . '<footer>安装完成后请删除 install/ 目录与站点根的 install.token · 数据只存放在你的服务器</footer>'
        . '</div></body></html>';
}

function ni_errors_html(array $errors): string
{
    if (!$errors) {
        return '';
    }
    $out = '<ul class="errors">';
    foreach ($errors as $err) {
        $out .= '<li>' . ni_h($err) . '</li>';
    }
    return $out . '</ul>';
}

function ni_form_errors_html(array $errors): string
{
    return ni_errors_html($errors);
}

/* =========================================================
   请求处理
   ========================================================= */
$step = isset($_GET['step']) ? (int)$_GET['step'] : 1;
if ($step < 1 || $step > 4) {
    $step = 1;
}
$errors = [];

/* ---------- 第 2 步提交：数据库 ---------- */
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $step === 2 && ni_post_str('action') === 'db') {
    ni_csrf_check();
    $dbHost = ni_post_str('host', '127.0.0.1');
    $dbPortRaw = ni_post_str('port', '3306');
    $dbName = ni_post_str('name');
    $dbUser = ni_post_str('user');
    $dbPass = ni_post_raw('pass');

    $dbPort = 0;
    if (!preg_match('/^\d{1,5}$/', $dbPortRaw)) {
        $errors[] = '端口应为 1–65535 之间的整数。';
    } else {
        $dbPort = (int)$dbPortRaw;
        if ($dbPort < 1 || $dbPort > 65535) {
            $errors[] = '端口应为 1–65535 之间的整数。';
            $dbPort = 0;
        }
    }
    if (!preg_match('/^[A-Za-z0-9_.:-]+$/', $dbHost)) {
        $errors[] = '数据库地址格式不正确，只能包含字母、数字、点、下划线、冒号与连字符。';
    }
    if (!preg_match('/^[A-Za-z0-9_]+$/', $dbName)) {
        $errors[] = '数据库名只能包含字母、数字与下划线。';
    }
    if (!preg_match('/^[A-Za-z0-9_]+$/', $dbUser)) {
        $errors[] = '数据库用户名只能包含字母、数字与下划线。';
    }
    if ($dbPass === '') {
        $errors[] = '请填写数据库密码。';
    }

    if (!$errors) {
        $db = [
            'host' => $dbHost,
            'port' => $dbPort,
            'name' => $dbName,
            'user' => $dbUser,
            'pass' => $dbPass,
        ];
        try {
            $pdo = ni_db_connect($db);
            $tables = $pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN);
            if (count($tables) > 0) {
                throw new RuntimeException('这个数据库里已经有表了。请先在宝塔新建一个空数据库，再回来安装。');
            }
            ni_import_schema($pdo, $SCHEMA_FILE);
            $_SESSION['db'] = $db;
            unset($_SESSION['db_form']);
            ni_redirect('?step=3');
        } catch (PDOException $e) {
            error_log('[nest-install] ' . $e->getMessage());
            /* 按 PDO 驱动错误码分类（$e->errorInfo[1]），只输出固定中文原因，不回显 PDO 原文 / SQLSTATE / 主机 / 库名 / 账号 / 密码 */
            $driverCode = isset($e->errorInfo[1]) ? (int)$e->errorInfo[1] : 0;
            if ($driverCode === 1045) {
                $errors[] = '数据库账号或密码错误：请检查数据库用户名与密码是否正确。';
            } elseif ($driverCode === 1049) {
                $errors[] = '数据库不存在：请先在宝塔创建该数据库（字符集 utf8mb4），再回来安装。';
            } elseif ($driverCode === 2002 || $driverCode === 2003) {
                $errors[] = '无法连接数据库服务器：请检查数据库地址、端口与 MySQL 服务是否正常。';
            } else {
                $errors[] = '数据库连接或建表失败，请检查地址、库名与账号是否正确。若建表中途失败，库中可能已残留部分数据表，请先清空该数据库后再重试。';
            }
        } catch (RuntimeException $e) {
            $errors[] = $e->getMessage();
        } catch (Throwable $e) {
            error_log('[nest-install] ' . $e->getMessage());
            $errors[] = '安装过程中出错，请查看服务器 PHP 错误日志。若建表中途失败，库中可能已残留部分数据表，请先清空该数据库后再重试。';
        }
    }
    /* 失败：非敏感字段回填会话（不含数据库密码） */
    $_SESSION['db_form'] = [
        'host' => $dbHost,
        'port' => $dbPortRaw,
        'name' => $dbName,
        'user' => $dbUser,
    ];
}

/* ---------- 第 3 步提交：管理员 ---------- */
if ($_SERVER['REQUEST_METHOD'] === 'POST' && $step === 3 && ni_post_str('action') === 'admin') {
    ni_csrf_check();
    $db = $_SESSION['db'] ?? null;
    if (!is_array($db)) {
        ni_redirect('?step=2');
    }
    $postUser = ni_post_str('username');
    $postPass = ni_post_raw('password');
    $postConfirm = ni_post_raw('password_confirm');
    $postSiteUrl = ni_post_str('site_url');

    if (!preg_match('/^[A-Za-z0-9_.-]{3,64}$/', $postUser)) {
        $errors[] = '管理员用户名需为 3–64 位字母、数字、下划线、点或连字符。';
    }
    /* 密码口径（Q-3 = 2-A）：下限 10 字符（按字符计）、上限 72 字节（bcrypt 只校验前 72 字节） */
    $postPassChars = function_exists('mb_strlen') ? (int)mb_strlen($postPass, 'UTF-8') : strlen($postPass);
    if ($postPassChars < 10 || strlen($postPass) > 72) {
        $errors[] = '管理员密码需至少 10 位，且不超过 72 字节（bcrypt 只校验前 72 字节；中文字符按 3 字节计）。';
    }
    if ($postPass !== $postConfirm) {
        $errors[] = '两次输入的密码不一致。';
    }
    if (!ni_site_url_ok($postSiteUrl)) {
        $errors[] = '站点地址需为 http(s)://主机[:端口][/子目录] 形式，不含查询串与片段。';
    }

    if (!$errors) {
        try {
            $pdo = ni_db_connect($db);
            $pdo->beginTransaction();
            $count = (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
            if ($count > 0) {
                throw new RuntimeException('已存在管理员账号，安装向导已锁定。');
            }
            $hash = password_hash($postPass, PASSWORD_DEFAULT);
            if (!is_string($hash) || $hash === '') {
                throw new RuntimeException('管理员密码哈希失败，请重试。');
            }
            $stmt = $pdo->prepare('INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)');
            $stmt->execute([$postUser, $hash, ni_now()]);
            $pdo->commit();

            /* 固定顺序：先写 config.php，再写 install.lock */
            ni_write_config($ROOT, $db, $postSiteUrl);
            ni_install_lock($LOCK_FILE);

            $_SESSION['install_done'] = [
                'username' => $postUser,
                'site_url' => $postSiteUrl,
            ];
            unset($_SESSION['db'], $_SESSION['db_form']);
            $step = 4;
        } catch (Throwable $e) {
            if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
                $pdo->rollBack();
            }
            if ($e instanceof PDOException) {
                error_log('[nest-install] ' . $e->getMessage());
                $errors[] = '创建管理员或写入配置失败，请检查数据库与目录权限，并查看服务器 PHP 错误日志。';
            } elseif ($e instanceof RuntimeException) {
                $errors[] = $e->getMessage();
            } else {
                error_log('[nest-install] ' . $e->getMessage());
                $errors[] = '安装过程中出错，请查看服务器 PHP 错误日志。';
            }
        }
    }
}

/* =========================================================
   渲染
   ========================================================= */
/* ---------- 第 4 步：完成 ---------- */
if ($step === 4) {
    $done = $_SESSION['install_done'] ?? null;
    if (!is_array($done)) {
        ni_redirect('?step=1');
    }
    $nginxSnippet = <<<'NGINX'
# 装完并删除 install/ 与 install.token 后使用；既有规则保持不变，以下为需确认 / 追加项。
# 安装阶段不要为 /install/ 写任何 location 规则（精确匹配会绕过 PHP 处理，拒绝规则会堵死向导）。
server_tokens off;

# Let's Encrypt / 宝塔 SSL 自动续期验证目录：必须用 ^~ 且写在点文件规则之前
location ^~ /.well-known/acme-challenge/ { allow all; }

# 敏感文件与目录拒绝访问（返回 404，不暴露存在性）
location = /config.php { deny all; return 404; }
location = /install.token { deny all; return 404; }
location = /install.lock { deny all; return 404; }
location ^~ /install/ { deny all; return 404; }
location ~* \.(sql|zip|md|bak|orig|log|ini)$ { deny all; return 404; }
location ~* \.(sqlite3?|db)$ { deny all; return 404; }
location ^~ /data/ { deny all; return 404; }
location ~ /\. { deny all; return 404; }

# ICS 日历订阅（可选）
rewrite ^/calendar\.ics$ /api/calendar-ics.php last;

client_max_body_size 8m;
NGINX;
    $phpCli = rtrim(PHP_BINDIR, "/\\") . '/php';
    $cronDefault = $phpCli . ' ' . $ROOT . '/api/notify.php';
    $cronAdvanced = "export NEST_SECRET_FILE=/www/wwwroot/<站点根外密钥文件绝对路径>\n" . $cronDefault;

    $body = '<h1>安装完成</h1>'
        . '<p class="lead">数据库、管理员与配置文件都已就绪，可以登录站点了。</p>'
        . '<table class="checks">'
        . '<tr><td>管理员用户名</td><td><strong>' . ni_h((string)$done['username']) . '</strong></td></tr>'
        . '<tr><td>站点地址</td><td><code>' . ni_h((string)$done['site_url']) . '</code></td></tr>'
        . '</table>'
        . '<h2>1. 立即清理安装入口</h2>'
        . '<p>请立即删除服务器上的 <code>install/</code> 目录与站点根的 <code>install.token</code>。安装锁 <code>install.lock</code> 已生成，重复访问向导会被拒绝。</p>'
        . '<h2>2. Nginx 整段配置（装完后确认 / 追加）</h2>'
        . '<p>既有规则保持不变，以下为需确认 / 追加项。安装阶段不得为 <code>/install/</code> 写任何 <code>location</code> 规则；请先删除 <code>install/</code> 与 <code>install.token</code>，再在站点 <code>server {}</code> 内按下面整段核对 / 追加并重载 Nginx。</p>'
        . '<div class="code">' . ni_h($nginxSnippet) . '</div>'
        . '<p class="note">验证清单：<code>curl -sI https://&lt;你的域名&gt;/config.php</code>、<code>/install.token</code>、<code>/install.lock</code>、<code>/schema.sql</code>、<code>/data/</code>、<code>/install/</code> 均应返回 <code>404</code>；<code>curl -sI https://&lt;你的域名&gt;/.well-known/acme-challenge/</code> 应可访问（不被点文件规则拦截）；修改后执行 <code>nginx -t &amp;&amp; nginx -s reload</code>。</p>'
        . '<h2>3. 计划任务（到期通知，每天 9:00 与 21:00 各一次）</h2>'
        . '<p>在宝塔「计划任务」新建两条 Shell 脚本任务，触发时间设置为每天 9:00 与 21:00 各执行一次。PHP 与脚本都使用绝对路径（PHP 路径取自 <code>PHP_BINDIR . "/php"</code>，不要使用 PHP-FPM 下的 <code>PHP_BINARY</code>）。</p>'
        . '<p><strong>默认版（config 密钥，推荐）</strong>：CLI 直接读取站点根 <code>config.php</code> 中的 <code>app_secret</code>，无需任何 <code>export</code>：</p>'
        . '<div class="code">' . ni_h($cronDefault) . '</div>'
        . '<p><strong>进阶版（已迁到根外密钥文件时）</strong>：仅在按下方可选进阶把密钥迁到站点根外密钥文件后使用，多一行 <code>export NEST_SECRET_FILE</code>：</p>'
        . '<div class="code">' . ni_h($cronAdvanced) . '</div>'
        . '<h2>4. 密钥存放（默认 config.php，可选进阶）</h2>'
        . '<p>安装器已把随机生成的 <code>app_secret</code> 写入站点根 <code>config.php</code>（默认标准拓扑）；日常运行无需迁移，计划任务默认版可直接读取。请确保 Nginx <code>location = /config.php { deny all; return 404; }</code> 规则生效，并让站点备份与数据库备份排除 <code>config.php</code>。</p>'
        . '<p><strong>可选进阶</strong>（仅当需要把密钥移出站点根时）：</p>'
        . '<ol class="steps-list">'
        . '<li>登录服务器，在站点根执行 <code>grep app_secret config.php</code> 取值（不要把密钥写进命令行参数）。</li>'
        . '<li>把取到的值写入站点根<strong>之外</strong>的密钥文件（例如 <code>/www/wwwroot/&lt;站点名&gt;.secret</code>），权限设为 <code>600</code>，属主 <code>www:www</code>。</li>'
        . '<li>在 PHP-FPM 池配置中增加 <code>env[NEST_SECRET_FILE] = /www/wwwroot/&lt;站点名&gt;.secret</code>（若启用了 <code>open_basedir</code>，需放行该路径），重载 PHP-FPM；计划任务改用上方进阶版脚本。</li>'
        . '<li>验证能正常登录并显示已保存的 API Key 后，<strong>再</strong>删除 <code>config.php</code> 里的 <code>app_secret</code> 行。</li>'
        . '</ol>'
        . '<p><strong class="warn">重要：</strong>迁移过程中不得更换密钥值，否则之前加密保存的 API 密钥（历史密文）将全部无法解密；站点备份与数据库备份必须排除 <code>config.php</code>。</p>'
        . '<h2>5. 登录站点</h2>'
        . '<p>用上面的管理员用户名与刚才设置的密码登录站点，即可开始使用。</p>'
        . '<div class="actions"><a class="btn" href="../">进入站点登录</a></div>';

    ni_page('安装完成', $body, 4);
    exit;
}

/* ---------- 第 3 步：管理员 ---------- */
if ($step === 3) {
    $db = $_SESSION['db'] ?? null;
    if (!is_array($db)) {
        ni_redirect('?step=2');
    }
    $valUser = isset($_POST['username']) && is_string($_POST['username']) ? trim($_POST['username']) : '';
    if (isset($_POST['site_url']) && is_string($_POST['site_url'])) {
        $valSiteUrl = trim($_POST['site_url']);
    } else {
        $valSiteUrl = ni_default_site_url();
    }
    $csrf = ni_csrf_token();
    $body = '<h1>创建管理员</h1>'
        . '<p class="lead">数据库：<code>' . ni_h((string)$db['name']) . '</code> · 用户：<code>' . ni_h((string)$db['user']) . '</code></p>'
        . ni_form_errors_html($errors)
        . '<form method="post" action="?step=3" autocomplete="off">'
        . '<input type="hidden" name="action" value="admin">'
        . '<input type="hidden" name="csrf" value="' . ni_h($csrf) . '">'
        . '<label for="ni-username">管理员用户名（3–64 位字母、数字、下划线、点或连字符）</label>'
        . '<input id="ni-username" name="username" type="text" required maxlength="64" value="' . ni_h($valUser) . '">'
        . '<label for="ni-password">密码（至少 10 位，且不超过 72 字节）</label>'
        . '<input id="ni-password" name="password" type="password" required minlength="10" maxlength="72">'
        . '<label for="ni-password2">确认密码</label>'
        . '<input id="ni-password2" name="password_confirm" type="password" required minlength="10" maxlength="72">'
        . '<label for="ni-site-url">站点地址（scheme://主机[:端口][/子目录]，用于通知与日历订阅里的链接）</label>'
        . '<input id="ni-site-url" name="site_url" type="url" required maxlength="200" value="' . ni_h($valSiteUrl) . '">'
        . '<p class="note">根目录部署只填协议、域名与可选端口（如 https://nest.example.com）；子目录部署追加目录前缀（如 https://example.com/nest）。不要带查询串或 #，可按实际访问地址修改。</p>'
        . '<div class="actions">'
        . '<a class="btn ghost" href="?step=2">上一步</a>'
        . '<button type="submit">完成安装</button>'
        . '</div></form>';
    ni_page('创建管理员', $body, 3);
    exit;
}

/* ---------- 第 2 步：数据库 ---------- */
if ($step === 2) {
    $form = $_SESSION['db_form'] ?? ['host' => '127.0.0.1', 'port' => '3306', 'name' => '', 'user' => ''];
    $csrf = ni_csrf_token();
    $body = '<h1>连接数据库</h1>'
        . '<p class="lead">请先在宝塔创建一个空的 MySQL 数据库（字符集 utf8mb4）。向导只连接并建表，不会创建数据库。</p>'
        . ni_errors_html($errors)
        . '<form method="post" action="?step=2" autocomplete="off">'
        . '<input type="hidden" name="action" value="db">'
        . '<input type="hidden" name="csrf" value="' . ni_h($csrf) . '">'
        . '<div class="row">'
        . '<div><label for="ni-db-host">数据库地址</label><input id="ni-db-host" name="host" type="text" required maxlength="200" value="' . ni_h((string)($form['host'] ?? '127.0.0.1')) . '"></div>'
        . '<div><label for="ni-db-port">端口</label><input id="ni-db-port" name="port" type="text" required maxlength="5" value="' . ni_h((string)($form['port'] ?? '3306')) . '"></div>'
        . '</div>'
        . '<label for="ni-db-name">数据库名</label>'
        . '<input id="ni-db-name" name="name" type="text" required maxlength="64" value="' . ni_h((string)($form['name'] ?? '')) . '">'
        . '<label for="ni-db-user">数据库用户名</label>'
        . '<input id="ni-db-user" name="user" type="text" required maxlength="64" value="' . ni_h((string)($form['user'] ?? '')) . '">'
        . '<label for="ni-db-pass">数据库密码</label>'
        . '<input id="ni-db-pass" name="pass" type="password" required autocomplete="new-password">'
        . '<p class="note">密码只保存在本次安装会话内存中，不落盘、不回显。</p>'
        . '<div class="actions">'
        . '<a class="btn ghost" href="?step=1">上一步</a>'
        . '<button type="submit">测试连接并建表</button>'
        . '</div></form>';
    ni_page('连接数据库', $body, 2);
    exit;
}

/* ---------- 第 1 步：环境检查 ---------- */
$schemaReadable = is_readable($SCHEMA_FILE);
$rootWritable = is_writable($ROOT);
$opensslLoaded = extension_loaded('openssl');
$curlLoaded = extension_loaded('curl');
$mbstringLoaded = extension_loaded('mbstring');

/* 运行期密钥环境变量检查：只探测 NEST_APP_SECRET / NEST_SECRET_FILE，与运行期口径一致；
   不读取也不展示 config.php 的 app_secret，不回显任何密钥值 */
$niEnvAppSecret = trim((string)getenv('NEST_APP_SECRET'));
$niEnvSecretFile = trim((string)getenv('NEST_SECRET_FILE'));
$secretEnvNames = [];
if ($niEnvAppSecret !== '') {
    $secretEnvNames[] = 'NEST_APP_SECRET';
}
if ($niEnvSecretFile !== '') {
    $secretEnvNames[] = 'NEST_SECRET_FILE';
}
$secretEnvValue = '';
$secretBlocking = [];
if ($niEnvAppSecret !== '') {
    $secretEnvValue = $niEnvAppSecret;
} elseif ($niEnvSecretFile !== '') {
    $niSecretRaw = @file_get_contents($niEnvSecretFile);
    if ($niSecretRaw === false) {
        $secretBlocking[] = 'NEST_SECRET_FILE 指向的密钥文件无法读取，运行期会硬阻断且不回退 config.php；请先修好该文件或清掉该环境变量后再安装';
    } else {
        $secretEnvValue = trim($niSecretRaw);
    }
}
if ($secretEnvValue !== '' && strlen($secretEnvValue) < 32) {
    $secretBlocking[] = '检测到运行期密钥来源值长度不足 32 位，运行期会判定 too_short 且不回退 config.php；请修正或清掉该环境变量后再安装';
}

$blocking = [
    ['PHP 版本 ≥ 7.4', version_compare(PHP_VERSION, '7.4', '>='), '当前 ' . PHP_VERSION],
    ['pdo_mysql 扩展', extension_loaded('pdo_mysql'), extension_loaded('pdo_mysql') ? '已加载' : '未加载'],
    ['openssl 扩展（API 密钥加密 / 加密备份 / 通知密钥）', $opensslLoaded, $opensslLoaded ? '已加载' : '未加载（去宝塔 PHP 设置 → 安装扩展 开启 openssl 后刷新本页）'],
    ['mbstring 扩展（管理员密码按字符计数）', $mbstringLoaded, $mbstringLoaded ? '已加载' : '未加载（缺失时无法按字符校验密码长度，去宝塔 PHP 设置 → 安装扩展 开启 mbstring 后刷新本页）'],
    ['Session 支持', function_exists('session_start'), function_exists('session_start') ? '可用' : '不可用'],
    ['JSON 支持', function_exists('json_encode'), function_exists('json_encode') ? '可用' : '不可用'],
    ['random_bytes 可用', function_exists('random_bytes'), function_exists('random_bytes') ? '可用' : '不可用'],
    ['schema.sql 可读', $schemaReadable, $schemaReadable ? '可读' : '不可读'],
    ['站点根目录可写', $rootWritable, $rootWritable ? '可写' : '不可写（写 config.php 与 install.lock 需要）'],
];
foreach ($secretBlocking as $secretMsg) {
    $blocking[] = ['运行期密钥环境变量（' . implode(' / ', $secretEnvNames) . '）', false, $secretMsg];
}
$warnings = [
    ['curl 扩展（官网图标 / 模型目录 / 接通测试 / Server酱通知；SMTP 邮箱通知不依赖 curl）', $curlLoaded,
        $curlLoaded ? '已加载' : '未加载：缺失时官网图标抓取、模型目录获取、接通测试与 Server酱通知将报错（SMTP 邮箱通知不依赖 curl）'],
];
if ($secretEnvNames) {
    $warnings[] = ['运行期密钥环境变量（' . implode(' / ', $secretEnvNames) . '）', false,
        '检测到运行期密钥来源环境变量；运行期将优先使用该来源，安装器写入的 config.php 可能被绕过'];
} else {
    $warnings[] = ['运行期密钥环境变量', true, '未设置（默认使用 config.php 中的 app_secret）'];
}
$envOk = true;
$rows = '';
foreach ($blocking as $item) {
    if (!$item[1]) {
        $envOk = false;
    }
    $rows .= '<tr><td>' . ni_h($item[0]) . '</td><td class="' . ($item[1] ? 'ok' : 'bad') . '">'
        . ($item[1] ? '通过' : '未通过') . ' · ' . ni_h($item[2]) . '</td></tr>';
}
foreach ($warnings as $item) {
    $rows .= '<tr><td>' . ni_h($item[0]) . '</td><td class="' . ($item[1] ? 'ok' : 'hint') . '">'
        . ($item[1] ? '通过' : '提示') . ' · ' . ni_h($item[2]) . '</td></tr>';
}
$rows .= '<tr><td>' . ni_h('会话目录 data/sessions') . '</td><td class="hint">说明 · '
    . ni_h('首次访问时自动创建（0700），无需手动创建') . '</td></tr>';

$body = '<h1>环境检查</h1>'
    . '<p class="lead">向导将检查运行环境、连接一个空 MySQL 数据库并建表，最后创建管理员账号、生成配置文件。</p>'
    . '<table class="checks">' . $rows . '</table>';
if ($envOk) {
    $body .= '<div class="actions"><a class="btn" href="?step=2">下一步：连接数据库</a></div>';
} else {
    $body .= '<p><strong class="warn">请先修复上面的未通过项后再继续安装。</strong></p>';
}
ni_page('环境检查', $body, 1);
