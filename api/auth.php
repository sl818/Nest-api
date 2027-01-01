<?php
/**
 * Nest台账 · 认证接口
 * GET  ?action=session   会话状态 + CSRF 令牌
 * POST {action:'login'}  登录（限流 + 失败延迟）
 * POST {action:'logout'} 登出（需 CSRF）
 * POST {action:'password'} 修改密码（需登录 + CSRF）
 */

declare(strict_types=1);

require __DIR__ . '/bootstrap.php';

nest_start_session();
$method = nest_method();

if ($method === 'GET') {
    $pdo = nest_db();
    $schemaReady = nest_table_exists($pdo, 'users');
    $hasUsers = nest_users_exist($pdo);
    $user = nest_user();
    /* 会话版本失效（其他会话改过密码）→ 视为未登录，清空旧会话 */
    if ($user !== null && !nest_session_epoch_valid($pdo)) {
        nest_reset_session();
        $user = null;
    }
    nest_json([
        'ok' => true,
        'authenticated' => $user !== null,
        'user' => $user,
        'csrf' => nest_csrf(),
        'needsSetup' => !$hasUsers,
        'schemaReady' => $schemaReady,
    ]);
}

if ($method !== 'POST') {
    nest_fail('不支持的请求方法', 405);
}

$body = nest_body();
$action = (string)($body['action'] ?? '');
$pdo = nest_db();

if ($action === 'login') {
    /* 安装入口残留阻断（Q-2）：install.lock 已存在（已安装）且 install/ 或 install.token 仍残留 → 403 拒绝登录，
       避免被抢先重装；置于 nest_login_cfg() / 限流 / 用户名读取之前，本分支不写 login_attempts */
    $nestSiteRoot = dirname(__DIR__);
    if (is_file($nestSiteRoot . '/install.lock') && (is_dir($nestSiteRoot . '/install') || is_file($nestSiteRoot . '/install.token'))) {
        nest_fail(
            '检测到安装入口残留（install/ 或 install.token），为避免被抢先重装已拒绝登录。请在服务器执行：rm -rf '
                . $nestSiteRoot . '/install && rm -f ' . $nestSiteRoot . '/install.token，然后刷新本页重新登录。',
            403,
            ['code' => 'install_residue']
        );
    }
    $lc = nest_login_cfg();
    $ip = nest_client_ip();
    /* 低频概率清理过期 login_attempts（约 1/20 次登录），降低每次登录的写入放大；
       未触发不影响当前统计正确性（窗口查询条件会忽略过期行） */
    if (random_int(1, 20) === 1) {
        nest_login_cleanup($pdo, $lc);
    }

    $username = nest_str($body['username'] ?? '', 64);
    $lock = nest_login_lock_status($pdo, $ip, $username, $lc);
    if ($lock !== null) {
        nest_audit('lockout', $lock . ':' . $username);
        nest_fail('尝试次数过多，请稍后再试', 429, ['code' => 'rate_limited']);
    }

    $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
    if ($username === '' || $password === '') {
        nest_fail('请输入用户名和密码', 400);
    }

    $stmt = $pdo->prepare('SELECT id, username, password_hash FROM users WHERE username = ?');
    $stmt->execute([$username]);
    $row = $stmt->fetch();
    $ok = $row && password_verify($password, (string)$row['password_hash']);

    if (!$ok) {
        nest_login_record_attempt($pdo, $ip, $username, false);
        nest_audit('login_fail', $username);
        usleep(350000); // 降低暴力破解效率
        nest_fail('用户名或密码错误', 401, ['code' => 'bad_credentials']);
    }
    nest_login_record_attempt($pdo, $ip, $username, true);

    if (password_needs_rehash((string)$row['password_hash'], PASSWORD_DEFAULT)) {
        $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')
            ->execute([password_hash($password, PASSWORD_DEFAULT), (int)$row['id']]);
    }

    session_regenerate_id(true);
    $_SESSION['uid'] = (int)$row['id'];
    $_SESSION['username'] = (string)$row['username'];
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    $_SESSION['last_active'] = time();
    $_SESSION['auth_at'] = time();
    $_SESSION['epoch'] = nest_session_epoch($pdo);
    $pdo->prepare('UPDATE users SET last_login_at = ? WHERE id = ?')->execute([nest_now(), (int)$row['id']]);
    nest_audit('login_ok', (string)$row['username']);

    nest_json([
        'ok' => true,
        'user' => ['id' => (int)$row['id'], 'username' => (string)$row['username']],
        'csrf' => $_SESSION['csrf'],
    ]);
}

if ($action === 'logout') {
    nest_require_csrf();
    $user = nest_user();
    if ($user) {
        nest_audit('logout', (string)$user['username']);
    }
    nest_clear_session();
    nest_json(['ok' => true]);
}

/* 再验证：当前密码通过后刷新新鲜会话窗口（供查看明文密钥 / 导出备份等敏感操作） */
if ($action === 'reauth') {
    $user = nest_require_auth();
    nest_require_csrf();
    $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
    $username = (string)$user['username'];
    $lc = nest_login_cfg();
    $ip = nest_client_ip();
    $lock = nest_login_lock_status($pdo, $ip, $username, $lc);
    if ($lock !== null) {
        nest_audit('lockout', $lock . ':' . $username);
        nest_fail('尝试次数过多，请稍后再试', 429, ['code' => 'rate_limited']);
    }
    if (!nest_verify_current_password($pdo, (int)$user['id'], $password)) {
        nest_login_record_attempt($pdo, $ip, $username, false);
        nest_audit('reauth_fail', $username);
        usleep(350000);
        nest_fail('当前密码不正确', 403, ['code' => 'bad_reauth']);
    }
    $_SESSION['auth_at'] = time();
    nest_audit('reauth_ok', $username);
    nest_json(['ok' => true]);
}

if ($action === 'password') {
    $user = nest_require_auth();
    nest_require_csrf();
    $current = isset($body['current']) && is_string($body['current']) ? $body['current'] : '';
    $next = isset($body['next']) && is_string($body['next']) ? $body['next'] : '';
    /* 密码口径（Q-3 = 2-A）：下限 10 字符（按字符计）、上限 72 字节（bcrypt 只校验前 72 字节） */
    $nextChars = function_exists('mb_strlen') ? (int)mb_strlen($next, 'UTF-8') : strlen($next);
    if ($nextChars < 10) {
        nest_fail('新密码至少 10 位', 400);
    }
    if (strlen($next) > 72) {
        nest_fail('新密码不能超过 72 字节（bcrypt 只校验前 72 字节；中文字符按 3 字节计）', 400);
    }
    if (!nest_verify_current_password($pdo, (int)$user['id'], $current)) {
        nest_fail('当前密码不正确', 403);
    }
    $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')
        ->execute([password_hash($next, PASSWORD_DEFAULT), $user['id']]);
    $newEpoch = nest_bump_session_epoch($pdo);
    $_SESSION['epoch'] = $newEpoch;
    $_SESSION['auth_at'] = time();
    session_regenerate_id(true);
    nest_audit('password_change', (string)$user['username']);
    nest_json(['ok' => true, 'csrf' => nest_csrf()]);
}

nest_fail('未知的操作', 400);
