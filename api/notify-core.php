<?php
/**
 * Nest台账 · 到期通知核心库（纯函数 + 数据访问）
 *
 * 职责：
 * - 通知配置读写（app_state 的 notify.settings / notify.secrets / notify.smtp）
 * - 密钥加密存储与脱敏回显（nest_encrypt / nest_decrypt / nest_mask）
 * - 订阅与触发 token 的懒生成 / 独立重置 / 校验
 * - 到期提醒的候选筛选、档位选择、文案拼装（供后续批次与 CLI 复用）
 *
 * 约定：
 * - 本文件只声明常量与函数，不做顶层查询、不输出任何内容。
 * - 所有业务输入通过参数传入，不直接读取请求超全局变量。
 * - 参数校验失败抛 InvalidArgumentException（中文可行动消息），不在此处终止请求。
 */

declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

/* =========================================================
   默认配置
   ========================================================= */
function nest_notify_defaults(): array
{
    return [
        'channels' => ['ics' => false, 'scmax' => false, 'mail' => false],
        'levels' => ['d7' => true, 'd3' => true, 'd0' => true],
        'sendTime' => '09:00',
        'tz' => 'Asia/Shanghai',
    ];
}

/* =========================================================
   配置读取（容错，不抛异常）
   ========================================================= */
function nest_notify_get_settings(PDO $pdo): array
{
    $defaults = nest_notify_defaults();
    $raw = nest_state_get($pdo, 'notify.settings', '');
    $data = (is_string($raw) && $raw !== '') ? json_decode($raw, true) : null;
    if (!is_array($data)) {
        return $defaults;
    }
    $out = $defaults;
    if (isset($data['channels']) && is_array($data['channels'])) {
        foreach (['ics', 'scmax', 'mail'] as $k) {
            if (array_key_exists($k, $data['channels']) && is_bool($data['channels'][$k])) {
                $out['channels'][$k] = $data['channels'][$k];
            }
        }
    }
    if (isset($data['levels']) && is_array($data['levels'])) {
        foreach (['d7', 'd3', 'd0'] as $k) {
            if (array_key_exists($k, $data['levels']) && is_bool($data['levels'][$k])) {
                $out['levels'][$k] = $data['levels'][$k];
            }
        }
    }
    if (isset($data['sendTime']) && is_string($data['sendTime']) && preg_match('/^\d{2}:\d{2}$/', $data['sendTime']) === 1) {
        $out['sendTime'] = $data['sendTime'];
    }
    if (isset($data['tz']) && is_string($data['tz']) && trim($data['tz']) !== '' && in_array($data['tz'], DateTimeZone::listIdentifiers(), true)) {
        $out['tz'] = $data['tz'];
    }
    return $out;
}

/* =========================================================
   配置校验（合并后严格校验）
   ========================================================= */
function nest_notify_validate_settings(array $in, array $base): array
{
    $defaults = nest_notify_defaults();
    $baseChannels = (isset($base['channels']) && is_array($base['channels'])) ? $base['channels'] : [];
    $baseLevels = (isset($base['levels']) && is_array($base['levels'])) ? $base['levels'] : [];

    $channels = $defaults['channels'];
    foreach (['ics', 'scmax', 'mail'] as $k) {
        if (array_key_exists($k, $baseChannels) && is_bool($baseChannels[$k])) {
            $channels[$k] = $baseChannels[$k];
        }
    }
    $levels = $defaults['levels'];
    foreach (['d7', 'd3', 'd0'] as $k) {
        if (array_key_exists($k, $baseLevels) && is_bool($baseLevels[$k])) {
            $levels[$k] = $baseLevels[$k];
        }
    }
    $sendTime = (isset($base['sendTime']) && is_string($base['sendTime'])) ? $base['sendTime'] : $defaults['sendTime'];
    $tz = (isset($base['tz']) && is_string($base['tz'])) ? $base['tz'] : $defaults['tz'];

    if (array_key_exists('channels', $in)) {
        if (!is_array($in['channels'])) {
            throw new InvalidArgumentException('通知渠道格式错误');
        }
        foreach (['ics', 'scmax', 'mail'] as $k) {
            if (array_key_exists($k, $in['channels'])) {
                if (!is_bool($in['channels'][$k])) {
                    throw new InvalidArgumentException('通知渠道开关必须为布尔值');
                }
                $channels[$k] = $in['channels'][$k];
            }
        }
    }
    if (array_key_exists('levels', $in)) {
        if (!is_array($in['levels'])) {
            throw new InvalidArgumentException('提醒档位格式错误');
        }
        foreach (['d7', 'd3', 'd0'] as $k) {
            if (array_key_exists($k, $in['levels'])) {
                if (!is_bool($in['levels'][$k])) {
                    throw new InvalidArgumentException('提醒档位开关必须为布尔值');
                }
                $levels[$k] = $in['levels'][$k];
            }
        }
    }
    if (array_key_exists('sendTime', $in)) {
        if (!is_string($in['sendTime']) || preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $in['sendTime']) !== 1) {
            throw new InvalidArgumentException('发送时刻格式应为 HH:MM（24 小时制，需补零）');
        }
        $sendTime = $in['sendTime'];
    }
    if (array_key_exists('tz', $in)) {
        if (!is_string($in['tz']) || !in_array($in['tz'], DateTimeZone::listIdentifiers(), true)) {
            throw new InvalidArgumentException('时区无效');
        }
        $tz = $in['tz'];
    }

    /* 合并后的完整值同样复查（防脏数据入库后二次使用） */
    if (preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $sendTime) !== 1) {
        throw new InvalidArgumentException('发送时刻格式应为 HH:MM（24 小时制，需补零）');
    }
    if (!in_array($tz, DateTimeZone::listIdentifiers(), true)) {
        throw new InvalidArgumentException('时区无效');
    }
    foreach (['ics', 'scmax', 'mail'] as $k) {
        if (!is_bool($channels[$k])) {
            throw new InvalidArgumentException('通知渠道开关必须为布尔值');
        }
    }
    foreach (['d7', 'd3', 'd0'] as $k) {
        if (!is_bool($levels[$k])) {
            throw new InvalidArgumentException('提醒档位开关必须为布尔值');
        }
    }

    return [
        'channels' => ['ics' => $channels['ics'], 'scmax' => $channels['scmax'], 'mail' => $channels['mail']],
        'levels' => ['d7' => $levels['d7'], 'd3' => $levels['d3'], 'd0' => $levels['d0']],
        'sendTime' => $sendTime,
        'tz' => $tz,
    ];
}

/* =========================================================
   密钥（仅密文落库；读取失败一律回空串，不抛异常）
   ========================================================= */
function nest_notify_get_secrets(PDO $pdo): array
{
    $out = ['scmaxKey' => '', 'smtpPass' => ''];
    $raw = nest_state_get($pdo, 'notify.secrets', '');
    if (!is_string($raw) || $raw === '') {
        return $out;
    }
    $plain = nest_decrypt($raw);
    if ($plain === '') {
        return $out;
    }
    $data = json_decode($plain, true);
    if (!is_array($data)) {
        return $out;
    }
    foreach (['scmaxKey', 'smtpPass'] as $k) {
        $out[$k] = (isset($data[$k]) && is_string($data[$k])) ? $data[$k] : '';
    }
    return $out;
}

/**
 * 非退出式密文解密（供持有运行锁的 runner 使用；绝不调用会退出进程的解密/失败输出函数）。
 * 返回 ['ok'=>bool, 'value'=>string, 'reason'=>string]；失败时 reason ∈ unconfigured/unreadable/too_short/mismatch/format。
 */
function nest_notify_decrypt_secret_safe(string $stored): array
{
    if ($stored === '') {
        return ['ok' => true, 'value' => '', 'reason' => 'empty'];
    }
    if (strncmp($stored, 'v1:', 3) !== 0) {
        return ['ok' => false, 'value' => '', 'reason' => 'format'];
    }
    $r = nest_app_secret_or_null();
    if (empty($r['ok']) || !isset($r['secret']) || !is_string($r['secret']) || $r['secret'] === '') {
        $reason = (isset($r['reason']) && is_string($r['reason'])) ? $r['reason'] : 'unconfigured';
        return ['ok' => false, 'value' => '', 'reason' => $reason];
    }
    $bin = base64_decode(substr($stored, 3), true);
    if ($bin === false || strlen($bin) < 28) {
        return ['ok' => false, 'value' => '', 'reason' => 'mismatch'];
    }
    $iv = substr($bin, 0, 12);
    $tag = substr($bin, 12, 16);
    $cipher = substr($bin, 28);
    $key = hash('sha256', $r['secret'], true);
    $plain = openssl_decrypt($cipher, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    if ($plain === false) {
        return ['ok' => false, 'value' => '', 'reason' => 'mismatch'];
    }
    return ['ok' => true, 'value' => $plain, 'reason' => 'ok'];
}

/**
 * runner 专用安全读取已保存通知密钥：无密文时返回两个空串；有密文时绝不静默吞掉解密失败。
 * 密钥环境缺失/不可读/过短抛 RuntimeException('app_secret_unavailable:<reason>')；
 * 密文格式或 GCM 校验失败（密钥不匹配/密文损坏）抛 RuntimeException('app_secret_mismatch')。绝不调用 exit。
 */
function nest_notify_get_secrets_safe(PDO $pdo): array
{
    $raw = nest_state_get($pdo, 'notify.secrets', '');
    if (!is_string($raw) || $raw === '') {
        return ['scmaxKey' => '', 'smtpPass' => ''];
    }
    $dec = nest_notify_decrypt_secret_safe($raw);
    if (empty($dec['ok'])) {
        $reason = isset($dec['reason']) ? (string)$dec['reason'] : '';
        if (in_array($reason, ['unconfigured', 'unreadable', 'too_short'], true)) {
            throw new RuntimeException('app_secret_unavailable:' . $reason);
        }
        throw new RuntimeException('app_secret_mismatch');
    }
    $data = json_decode((string)$dec['value'], true);
    if (!is_array($data)) {
        throw new RuntimeException('app_secret_mismatch');
    }
    $out = ['scmaxKey' => '', 'smtpPass' => ''];
    foreach (['scmaxKey', 'smtpPass'] as $k) {
        $out[$k] = (isset($data[$k]) && is_string($data[$k])) ? $data[$k] : '';
    }
    return $out;
}

function nest_notify_mask_secret(string $secret): string
{
    return nest_mask($secret);
}

/* =========================================================
   SMTP 非敏感配置
   ========================================================= */
function nest_notify_smtp_get(PDO $pdo): array
{
    $out = ['host' => '', 'port' => 465, 'secure' => 'ssl', 'user' => '', 'from' => '', 'to' => ''];
    $raw = nest_state_get($pdo, 'notify.smtp', '');
    $data = (is_string($raw) && $raw !== '') ? json_decode($raw, true) : null;
    if (!is_array($data)) {
        return $out;
    }
    foreach (['host', 'user', 'from', 'to'] as $k) {
        if (isset($data[$k]) && is_string($data[$k])) {
            $out[$k] = $data[$k];
        }
    }
    if (isset($data['port'])) {
        $p = $data['port'];
        if (is_int($p) && $p >= 1 && $p <= 65535) {
            $out['port'] = $p;
        } elseif (is_string($p) && preg_match('/^\d{1,5}$/', $p) === 1 && (int)$p >= 1 && (int)$p <= 65535) {
            $out['port'] = (int)$p;
        }
    }
    if (isset($data['secure']) && is_string($data['secure']) && in_array($data['secure'], ['ssl', 'starttls', 'none'], true)) {
        $out['secure'] = $data['secure'];
    }
    return $out;
}

/* =========================================================
   ICS / 触发 token（懒生成、独立重置、恒定时间校验）
   ========================================================= */
function nest_notify_token_key(string $which): string
{
    if ($which === 'ics') {
        return 'notify.ics_token';
    }
    if ($which === 'trigger') {
        return 'notify.trigger_token';
    }
    throw new InvalidArgumentException('未知的 token 类型');
}

function nest_notify_token_get(PDO $pdo, string $which): string
{
    $key = nest_notify_token_key($which);
    $current = nest_state_get($pdo, $key, '');
    if (is_string($current) && preg_match('/^[0-9a-f]{64}$/', $current) === 1) {
        return $current;
    }
    $token = bin2hex(random_bytes(32));
    nest_state_set($pdo, $key, $token);
    return $token;
}

function nest_notify_token_rotate(PDO $pdo, string $which): string
{
    $key = nest_notify_token_key($which);
    $old = nest_state_get($pdo, $key, '');
    do {
        $token = bin2hex(random_bytes(32));
    } while (is_string($old) && $old !== '' && hash_equals($old, $token));
    nest_state_set($pdo, $key, $token);
    return $token;
}

function nest_notify_token_ok(PDO $pdo, string $which, string $token): bool
{
    if ($token === '') {
        return false;
    }
    $stored = nest_notify_token_get($pdo, $which);
    return hash_equals($stored, $token);
}

/* =========================================================
   日期与候选筛选
   ========================================================= */
function nest_notify_valid_date($value): ?string
{
    if (!is_string($value) || preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) !== 1) {
        return null;
    }
    $d = DateTimeImmutable::createFromFormat('!Y-m-d', $value, new DateTimeZone('UTC'));
    if ($d === false || $d->format('Y-m-d') !== $value) {
        return null;
    }
    return $value;
}

function nest_notify_is_eligible_record(array $row): bool
{
    if (nest_notify_valid_date($row['next_date'] ?? null) === null) {
        return false;
    }
    $status = (string)($row['status'] ?? '');
    if (!in_array($status, ['testing', 'ready', 'active', 'low'], true)) {
        return false;
    }
    /* 只排除官方余额制；中转站余额型填了到期日同样提醒 */
    if (($row['category'] ?? '') === 'subscription' && ($row['usage_type'] ?? '') === 'balance') {
        return false;
    }
    return true;
}

function nest_notify_days_left(string $dueDate, string $todayYmd): int
{
    $tz = new DateTimeZone('UTC');
    $d1 = new DateTimeImmutable($todayYmd . ' 00:00:00', $tz);
    $d2 = new DateTimeImmutable($dueDate . ' 00:00:00', $tz);
    return (int)$d1->diff($d2)->format('%r%a');
}

function nest_notify_pick_level(array $enabledLevels, int $daysLeft, array $sentLevelsForChannel): ?array
{
    $map = ['d7' => 7, 'd3' => 3, 'd0' => 0];
    $bestLevel = null;
    $bestN = null;
    foreach ($map as $lv => $n) {
        if (empty($enabledLevels[$lv])) {
            continue;
        }
        if ($daysLeft > $n) {
            continue;
        }
        if ($bestN === null || $n < $bestN) {
            $bestLevel = $lv;
            $bestN = $n;
        }
    }
    if ($bestLevel === null || $bestN === null) {
        return null;
    }
    /* 只认已到达档位中 N 最小的一档；它已发过就跳过本轮，不倒补更旧档位 */
    if (in_array($bestLevel, $sentLevelsForChannel, true)) {
        return null;
    }
    return [
        'level' => $bestLevel,
        'n' => $bestN,
        'backfill' => ($daysLeft < $bestN),
    ];
}

/* =========================================================
   通知文案（不含密钥 / 不含续费字样）
   ========================================================= */
function nest_notify_copy(array $candidate, string $linkUrl = ''): array
{
    $level = (string)($candidate['level'] ?? '');
    if (!in_array($level, ['d7', 'd3', 'd0'], true)) {
        throw new InvalidArgumentException('未知的提醒档位');
    }
    $name = (string)($candidate['record_name'] ?? '');
    $due = (string)($candidate['due_date'] ?? '');
    $n = max(0, (int)($candidate['days_left'] ?? 0));

    if ($level === 'd0') {
        $title = 'Nest台账：' . $name . ' 今天到期';
        $plainBody = $name . ' 今天（' . $due . '）到期，剩余额度今天记得使用。';
    } else {
        $title = 'Nest台账：' . $name . ' 还有 ' . $n . ' 天到期，剩余额度记得使用';
        $plainBody = $name . ' 将于 ' . $due . ' 到期，还剩 ' . $n . ' 天。剩余额度记得在这几天用掉，别浪费。';
    }

    $body = $plainBody;
    if (!empty($candidate['backfill'])) {
        $title .= '（补提醒）';
        $body = "（补提醒）\n" . $body;
    }
    if (isset($candidate['quota_summary']) && is_string($candidate['quota_summary']) && $candidate['quota_summary'] !== '') {
        $body .= "\n" . $candidate['quota_summary'];
    }
    /* 只附完整绝对地址；域名未配置（CLI 且无 site_url）时省略直达链接，绝不输出相对路径 */
    $target = trim($linkUrl);
    if ($target !== '' && preg_match('#^https?://#i', $target) === 1 && strpbrk($target, "\r\n") === false) {
        $body .= "\n直达链接：" . $target;
    }

    return ['title' => $title, 'body' => $body, 'plainBody' => $plainBody];
}

/* =========================================================
   候选生成（供 N2 / N3 调用；本函数不看 channels 开关）
   ========================================================= */
function nest_notify_candidates(PDO $pdo, array $settings, DateTimeImmutable $now, string $channel): array
{
    if ($channel !== 'scmax' && $channel !== 'mail') {
        throw new InvalidArgumentException('未知的通知渠道');
    }
    $tzName = isset($settings['tz']) && is_string($settings['tz']) ? $settings['tz'] : 'Asia/Shanghai';
    try {
        $tzObj = new DateTimeZone($tzName);
    } catch (Throwable $e) {
        $tzObj = new DateTimeZone('Asia/Shanghai');
    }
    $nowLocal = $now->setTimezone($tzObj);
    $today = $nowLocal->format('Y-m-d');
    $levels = (isset($settings['levels']) && is_array($settings['levels'])) ? $settings['levels'] : nest_notify_defaults()['levels'];

    $stmt = $pdo->query("SELECT id, name, category, status, usage_type, next_date, quota_balance, quota_unit, usage_used, usage_total, created_at FROM records WHERE next_date IS NOT NULL AND next_date != '' ORDER BY next_date ASC, name ASC");
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

    $sentMap = [];
    $dst = $pdo->prepare('SELECT record_id, level, due_date FROM notify_dedupe WHERE channel = ?');
    $dst->execute([$channel]);
    foreach ($dst->fetchAll(PDO::FETCH_ASSOC) as $d) {
        $k = (string)$d['record_id'] . '|' . (string)$d['due_date'];
        if (!isset($sentMap[$k])) {
            $sentMap[$k] = [];
        }
        $sentMap[$k][] = (string)$d['level'];
    }

    $out = [];
    foreach ($rows as $row) {
        if (!nest_notify_is_eligible_record($row)) {
            continue;
        }
        $dueDate = (string)$row['next_date'];
        $daysLeft = nest_notify_days_left($dueDate, $today);
        if ($daysLeft < 0) {
            continue;
        }
        $key = (string)$row['id'] . '|' . $dueDate;
        $sent = $sentMap[$key] ?? [];
        $pick = nest_notify_pick_level($levels, $daysLeft, $sent);
        if ($pick === null) {
            continue;
        }
        $quotaSummary = '';
        $qb = $row['quota_balance'] ?? null;
        if ($qb !== null && $qb !== '') {
            $num = rtrim(rtrim(sprintf('%.4f', (float)$qb), '0'), '.');
            if ($num === '-0') {
                $num = '0';
            }
            $unit = trim((string)($row['quota_unit'] ?? ''));
            $quotaSummary = '当前剩余额度：' . $num . ($unit !== '' ? ' ' . $unit : '');
        } elseif (($row['usage_total'] ?? null) !== null && (float)$row['usage_total'] > 0) {
            $used = rtrim(rtrim(sprintf('%.4f', (float)($row['usage_used'] ?? 0)), '0'), '.');
            $total = rtrim(rtrim(sprintf('%.4f', (float)$row['usage_total']), '0'), '.');
            if ($used === '-0') {
                $used = '0';
            }
            if ($total === '-0') {
                $total = '0';
            }
            $quotaSummary = '周期额度已用：' . $used . ' / ' . $total;
        }
        $out[] = [
            'record_id' => (string)$row['id'],
            'record_name' => (string)$row['name'],
            'level' => $pick['level'],
            'n' => $pick['n'],
            'due_date' => $dueDate,
            'days_left' => $daysLeft,
            'backfill' => $pick['backfill'],
            'quota_summary' => $quotaSummary,
        ];
    }
    return $out;
}

/* =========================================================
   SMTP 配置校验与保存
   ========================================================= */
function nest_notify_smtp_validate(array $mergedSmtp): array
{
    $host = $mergedSmtp['host'] ?? '';
    $port = $mergedSmtp['port'] ?? 465;
    $secure = $mergedSmtp['secure'] ?? 'ssl';
    $user = $mergedSmtp['user'] ?? '';
    $from = $mergedSmtp['from'] ?? '';
    $to = $mergedSmtp['to'] ?? '';

    foreach (['host' => $host, 'user' => $user, 'from' => $from, 'to' => $to] as $key => $val) {
        if (!is_string($val)) {
            throw new InvalidArgumentException('邮箱配置字段类型错误：' . $key);
        }
        if (strpos($val, "\r") !== false || strpos($val, "\n") !== false || strpos($val, "\0") !== false) {
            throw new InvalidArgumentException('邮箱配置字段不能包含换行或空字符');
        }
    }
    $host = trim($host);
    $user = trim($user);
    $from = trim($from);
    $to = trim($to);

    if (is_int($port)) {
        $portNum = $port;
    } elseif (is_string($port) && preg_match('/^\d{1,5}$/', $port) === 1) {
        $portNum = (int)$port;
    } else {
        throw new InvalidArgumentException('SMTP 端口必须为 1–65535 的整数');
    }
    if ($portNum < 1 || $portNum > 65535) {
        throw new InvalidArgumentException('SMTP 端口必须为 1–65535 的整数');
    }
    if (!is_string($secure) || !in_array($secure, ['ssl', 'starttls', 'none'], true)) {
        throw new InvalidArgumentException('SMTP 加密方式无效');
    }
    if ($host !== '') {
        if (strlen($host) > 253) {
            throw new InvalidArgumentException('SMTP 主机名过长');
        }
        if (preg_match('/\s/', $host) === 1 || strpos($host, '@') !== false || strpos($host, '/') !== false || preg_match('/^[A-Za-z0-9.\-:]+$/', $host) !== 1) {
            throw new InvalidArgumentException('SMTP 主机名格式无效');
        }
    }
    foreach (['收件邮箱' => $to, '发件人' => $from] as $label => $addr) {
        if ($addr !== '') {
            if (strlen($addr) > 254 || filter_var($addr, FILTER_VALIDATE_EMAIL) === false) {
                throw new InvalidArgumentException($label . '格式无效');
            }
        }
    }
    return ['host' => $host, 'port' => $portNum, 'secure' => $secure, 'user' => $user, 'from' => $from, 'to' => $to];
}

function nest_notify_save(PDO $pdo, array $in): array
{
    $oldSettings = nest_notify_get_settings($pdo);
    $settingsIn = [];
    if (array_key_exists('settings', $in)) {
        if (!is_array($in['settings'])) {
            throw new InvalidArgumentException('settings 格式错误');
        }
        $settingsIn = $in['settings'];
    }
    $newSettings = nest_notify_validate_settings($settingsIn, $oldSettings);

    $oldSmtp = nest_notify_smtp_get($pdo);
    $smtpIn = [];
    if (array_key_exists('smtp', $in)) {
        if (!is_array($in['smtp'])) {
            throw new InvalidArgumentException('smtp 格式错误');
        }
        $smtpIn = $in['smtp'];
    }
    $mergedSmtp = $oldSmtp;
    foreach (['host', 'port', 'secure', 'user', 'from', 'to'] as $k) {
        if (array_key_exists($k, $smtpIn)) {
            $mergedSmtp[$k] = $smtpIn[$k];
        }
    }
    $newSmtp = nest_notify_smtp_validate($mergedSmtp);

    $secrets = nest_notify_get_secrets($pdo);
    if (array_key_exists('scmaxKey', $in)) {
        if (!is_string($in['scmaxKey'])) {
            throw new InvalidArgumentException('SendKey 格式错误');
        }
        $rawKey = trim($in['scmaxKey']);
        if ($rawKey !== '') {
            if (strncmp($rawKey, 'scx-', 4) !== 0) {
                throw new InvalidArgumentException('仅支持 Server酱 Max（SendKey 以 scx- 开头）；旧版 Turbo / Server酱³ 不受支持');
            }
            if (preg_match('/^scx-\d+-[A-Za-z0-9]{24}$/', $rawKey) !== 1) {
                throw new InvalidArgumentException('SendKey 格式应为 scx-<uid>-<24位字符>（区分大小写）');
            }
            $secrets['scmaxKey'] = $rawKey;
        }
    }
    if (array_key_exists('smtpPass', $in)) {
        if (!is_string($in['smtpPass'])) {
            throw new InvalidArgumentException('SMTP 密码格式错误');
        }
        $rawPass = $in['smtpPass'];
        if ($rawPass !== '') {
            if (strlen($rawPass) > 256 || strpos($rawPass, "\r") !== false || strpos($rawPass, "\n") !== false || strpos($rawPass, "\0") !== false) {
                throw new InvalidArgumentException('SMTP 密码无效（长度不能超过 256 且不能包含换行）');
            }
            $secrets['smtpPass'] = $rawPass;
        }
    }

    /* 渠道开启守卫：在合并后的配置上判定 */
    if (!empty($newSettings['channels']['scmax']) && $secrets['scmaxKey'] === '') {
        throw new InvalidArgumentException('请先保存 Server酱 Max SendKey 再开启该渠道');
    }
    if (!empty($newSettings['channels']['mail'])) {
        $mailReady = $newSmtp['host'] !== ''
            && filter_var($newSmtp['to'], FILTER_VALIDATE_EMAIL) !== false
            && filter_var($newSmtp['from'], FILTER_VALIDATE_EMAIL) !== false
            && ($newSmtp['user'] === '' || $secrets['smtpPass'] !== '');
        if (!$mailReady) {
            throw new InvalidArgumentException('请先完整填写收件邮箱与 SMTP 配置再开启邮箱渠道');
        }
    }

    /* 全部校验通过后才写库（校验失败前不写任何键） */
    if ($secrets['scmaxKey'] !== '' || $secrets['smtpPass'] !== '') {
        nest_state_set($pdo, 'notify.secrets', nest_encrypt(json_encode(['scmaxKey' => $secrets['scmaxKey'], 'smtpPass' => $secrets['smtpPass']], JSON_UNESCAPED_UNICODE)));
    }
    nest_state_set($pdo, 'notify.settings', (string)json_encode($newSettings, JSON_UNESCAPED_UNICODE));
    nest_state_set($pdo, 'notify.smtp', (string)json_encode($newSmtp, JSON_UNESCAPED_UNICODE));
    nest_audit('notify_save', 'settings updated');

    return ['settings' => $newSettings, 'smtp' => $newSmtp];
}

/* =========================================================
   绝对地址辅助（Host 已过白名单正则，不原样拼接未校验输入）
   ========================================================= */

/** site_url 白名单：http(s)://host[:port][/subpath]，允许子目录前缀与尾斜杠，禁止查询串 / 片段 / 用户信息 */
function nest_notify_site_url_ok(string $url): bool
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

/** 当前 HTTP 请求的站点子目录前缀（如 /nest）；无法判定时返回空串 */
function nest_notify_request_base_path(): string
{
    $script = isset($_SERVER['SCRIPT_NAME']) && is_string($_SERVER['SCRIPT_NAME'])
        ? str_replace('\\', '/', $_SERVER['SCRIPT_NAME'])
        : '';
    if ($script === '') {
        return '';
    }
    $pos = strrpos($script, '/api/');
    if ($pos !== false) {
        $base = substr($script, 0, $pos);
    } else {
        $base = rtrim(str_replace('\\', '/', dirname($script)), '/');
    }
    if ($base === '' || $base === '.') {
        return '';
    }
    return preg_match('#^(/[A-Za-z0-9._~\-]+)+$#', $base) === 1 ? $base : '';
}

function nest_notify_abs_url(string $relPath): string
{
    $rel = ltrim($relPath, '/');
    if ($rel === '') {
        return '';
    }
    $cfg = nest_config();
    $siteUrl = (isset($cfg['site_url']) && is_string($cfg['site_url'])) ? trim($cfg['site_url']) : '';
    if ($siteUrl !== '' && nest_notify_site_url_ok($siteUrl)) {
        return rtrim($siteUrl, '/') . '/' . $rel;
    }
    $host = isset($_SERVER['HTTP_HOST']) ? trim((string)$_SERVER['HTTP_HOST']) : '';
    if ($host !== '' && preg_match('/^(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.\-]+)(:[0-9]{1,5})?$/', $host) === 1) {
        $https = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
            || (($_SERVER['SERVER_PORT'] ?? '') == 443);
        if (!$https && !empty($cfg['trust_proxy']) && isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower((string)$_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https') {
            $https = true;
        }
        $base = nest_notify_request_base_path();
        return ($https ? 'https' : 'http') . '://' . $host . $base . '/' . $rel;
    }
    /* 不在 HTTP 请求中（如计划任务 CLI）且未配置合法 site_url：返回空串，调用方不生成链接 */
    return '';
}

/* =========================================================
   设置页 payload（绝不回显密钥原文）
   ========================================================= */
function nest_notify_settings_payload(PDO $pdo): array
{
    $settings = nest_notify_get_settings($pdo);
    $secrets = nest_notify_get_secrets($pdo);
    $smtp = nest_notify_smtp_get($pdo);

    $icsToken = nest_notify_token_get($pdo, 'ics');
    $triggerToken = nest_notify_token_get($pdo, 'trigger');
    $icsPath = 'calendar.ics?token=' . $icsToken;
    $icsDirectPath = 'api/calendar-ics.php?token=' . $icsToken;
    $triggerPath = 'api/notify.php?token=' . $triggerToken;

    $cliPath = str_replace('\\', '/', __DIR__ . '/notify.php');
    $cliCommand = (strpos($cliPath, ' ') !== false ? 'php "' . $cliPath . '"' : 'php ' . $cliPath);

    $smtpConfigured = $smtp['host'] !== ''
        && filter_var($smtp['to'], FILTER_VALIDATE_EMAIL) !== false
        && filter_var($smtp['from'], FILTER_VALIDATE_EMAIL) !== false
        && ($smtp['user'] === '' || $secrets['smtpPass'] !== '');

    $logs = [];
    $status = ['scmax' => null, 'smtp' => null];
    try {
        $rows = $pdo->query('SELECT created_at, channel, record_name, level, kind, ok, status_code, message FROM notify_logs ORDER BY id DESC LIMIT 8')->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as $r) {
            $logs[] = [
                'created_at' => (string)$r['created_at'],
                'channel' => (string)$r['channel'],
                'record_name' => (string)$r['record_name'],
                'level' => (string)$r['level'],
                'kind' => (string)$r['kind'],
                'ok' => (int)$r['ok'],
                'status_code' => ($r['status_code'] === null) ? null : (int)$r['status_code'],
                'message' => (string)$r['message'],
            ];
        }
        /* 日志 channel 取值：scmax / mail；status 键沿用 scmax / smtp */
        foreach (['scmax' => 'scmax', 'smtp' => 'mail'] as $statusKey => $logChannel) {
            $st = $pdo->prepare('SELECT created_at, ok, message FROM notify_logs WHERE channel = ? ORDER BY id DESC LIMIT 1');
            $st->execute([$logChannel]);
            $row = $st->fetch(PDO::FETCH_ASSOC);
            if ($row) {
                $status[$statusKey] = [
                    'ok' => (bool)$row['ok'],
                    'at' => (string)$row['created_at'],
                    'message' => (string)$row['message'],
                ];
            }
        }
    } catch (Throwable $e) {
        $logs = [];
        $status = ['scmax' => null, 'smtp' => null];
    }

    return [
        'ok' => true,
        'settings' => $settings,
        'scmax' => [
            'configured' => $secrets['scmaxKey'] !== '',
            'masked' => nest_notify_mask_secret($secrets['scmaxKey']),
        ],
        'smtp' => [
            'configured' => $smtpConfigured,
            'host' => $smtp['host'],
            'port' => $smtp['port'],
            'secure' => $smtp['secure'],
            'user' => $smtp['user'],
            'from' => $smtp['from'],
            'to' => $smtp['to'],
            'masked' => nest_notify_mask_secret($secrets['smtpPass']),
        ],
        'ics' => [
            'path' => $icsPath,
            'url' => nest_notify_abs_url($icsPath),
            'directPath' => $icsDirectPath,
            'directUrl' => nest_notify_abs_url($icsDirectPath),
        ],
        'trigger' => [
            'path' => $triggerPath,
            'url' => nest_notify_abs_url($triggerPath),
        ],
        'cli' => [
            'command' => $cliCommand,
            'path' => $cliPath,
        ],
        'lastLogs' => $logs,
        'status' => $status,
    ];
}

/* =========================================================
   ICS 日历订阅输出（N2）
   ========================================================= */

/**
 * RFC 5545 文本转义：反斜杠 → 换行 → 逗号 / 分号（顺序固定，避免二次转义）。
 */
function nest_notify_ics_escape(string $text): string
{
    $s = str_replace('\\', '\\\\', $text);
    $s = str_replace(["\r\n", "\r"], "\n", $s);
    $s = str_replace("\n", '\\n', $s);
    $s = str_replace([',', ';'], ['\\,', '\\;'], $s);
    return $s;
}

/**
 * RFC 5545 折行：每条物理行 ≤ $limit 字节（默认 75），UTF-8 多字节字符不切断。
 * 首段内容最多 $limit 字节；后续段带 1 个前导空格，内容最多 $limit - 1 字节；
 * 返回用 "\r\n " 连接的物理段（首段无前导空格）。
 */
function nest_notify_ics_fold(string $line, int $limit = 75): string
{
    $line = str_replace(["\r\n", "\r", "\n"], '', $line);
    if ($limit < 2) {
        $limit = 2;
    }
    $byteLen = strlen($line);
    if ($byteLen <= $limit) {
        return $line;
    }
    $segments = [];
    $start = 0;
    while ($start < $byteLen) {
        $budget = ($start === 0) ? $limit : ($limit - 1);
        $end = $start + $budget;
        if ($end >= $byteLen) {
            $segments[] = substr($line, $start);
            break;
        }
        /* 切分点落在 UTF-8 续字节上时回退到该字符起始字节：既不切断汉字，也不超物理行字节上限 */
        while ($end > $start && (ord($line[$end]) & 0xC0) === 0x80) {
            $end--;
        }
        if ($end <= $start) {
            /* 极端异常边界（单个字符超过预算）：至少吞掉一个完整字符，避免死循环 */
            $end = $start + 1;
            while ($end < $byteLen && (ord($line[$end]) & 0xC0) === 0x80) {
                $end++;
            }
        }
        $segments[] = substr($line, $start, $end - $start);
        $start = $end;
    }
    $out = '';
    foreach ($segments as $i => $seg) {
        if ($i > 0) {
            $out .= "\r\n ";
        }
        $out .= $seg;
    }
    return $out;
}

/**
 * VEVENT 的 DTSTAMP：只由记录的 created_at 决定（UTC），不随请求时间漂移。
 */
function nest_notify_ics_dtstamp(array $row): string
{
    $ts = isset($row['created_at']) ? strtotime((string)$row['created_at']) : false;
    if ($ts === false) {
        $ts = strtotime((string)($row['next_date'] ?? '') . ' 00:00:00 UTC');
    }
    if ($ts === false) {
        $ts = 0;
    }
    return gmdate('Ymd\THis\Z', $ts);
}

/**
 * 生成完整 ICS 文本（纯读取，不写 records / notify_dedupe / notify_logs / audit_logs）。
 * - 仅输出未过期（daysLeft >= 0）且符合通知资格的记录（不调用 nest_notify_candidates）。
 * - 每个订阅 1 个浮动全天 VEVENT：DTSTART = 到期日，DTEND = 次日；UID 仅含记录 id。
 * - SUMMARY 用当天档标题，DESCRIPTION 用 plainBody（不含金额 / 余额细节 / 密钥 / 链接）。
 * - VALARM 按勾选档位输出目标日 09:00（settings.tz）转 UTC，与 sendTime 无关。
 * - channels.ics 关闭时返回合法空 VCALENDAR（无 VEVENT）。
 */
function nest_notify_ics_build(PDO $pdo, array $settings, DateTimeImmutable $now): string
{
    $tzName = (isset($settings['tz']) && is_string($settings['tz'])) ? trim($settings['tz']) : '';
    $tzObj = null;
    if ($tzName !== '') {
        try {
            $tzObj = new DateTimeZone($tzName);
        } catch (Throwable $e) {
            $tzObj = null;
        }
    }
    if ($tzObj === null) {
        $tzName = 'Asia/Shanghai';
        $tzObj = new DateTimeZone($tzName);
    }
    $nowLocal = $now->setTimezone($tzObj);
    $today = $nowLocal->format('Y-m-d');
    $levels = (isset($settings['levels']) && is_array($settings['levels']))
        ? $settings['levels']
        : nest_notify_defaults()['levels'];
    $icsOn = isset($settings['channels']) && is_array($settings['channels']) && !empty($settings['channels']['ics']);

    $lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Nest-API//Nest Ledger//ZH',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:Nest台账到期',
        'X-WR-TIMEZONE:' . $tzName,
        'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
        'X-PUBLISHED-TTL:PT12H',
    ];

    if ($icsOn) {
        $stmt = $pdo->query("SELECT id, name, next_date, status, category, usage_type, created_at FROM records WHERE next_date IS NOT NULL AND next_date != '' ORDER BY next_date ASC, name ASC");
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as $row) {
            if (!nest_notify_is_eligible_record($row)) {
                continue;
            }
            $due = (string)$row['next_date'];
            if (nest_notify_days_left($due, $today) < 0) {
                continue;
            }
            $dueObj = new DateTimeImmutable($due . ' 00:00:00', $tzObj);
            $dtStart = str_replace('-', '', $due);
            $dtEnd = $dueObj->modify('+1 day')->format('Ymd');

            $base = [
                'record_name' => (string)$row['name'],
                'due_date' => $due,
                'days_left' => 0,
                'level' => 'd0',
                'backfill' => false,
                'quota_summary' => '',
            ];
            $copy = nest_notify_copy($base);

            $lines[] = 'BEGIN:VEVENT';
            $lines[] = 'UID:' . nest_notify_ics_escape((string)$row['id']) . '@nest-ledger';
            $lines[] = 'DTSTAMP:' . nest_notify_ics_dtstamp($row);
            $lines[] = 'DTSTART;VALUE=DATE:' . $dtStart;
            $lines[] = 'DTEND;VALUE=DATE:' . $dtEnd;
            $lines[] = 'SUMMARY:' . nest_notify_ics_escape((string)$copy['title']);
            $lines[] = 'DESCRIPTION:' . nest_notify_ics_escape((string)$copy['plainBody']);

            foreach (['d7' => 7, 'd3' => 3, 'd0' => 0] as $lv => $levelN) {
                if (empty($levels[$lv])) {
                    continue;
                }
                $targetDay = (new DateTimeImmutable($due . ' 00:00:00', $tzObj))->modify('-' . $levelN . ' days')->format('Y-m-d');
                $localTrigger = new DateTimeImmutable($targetDay . ' 09:00:00', $tzObj);
                $utcTrigger = $localTrigger->setTimezone(new DateTimeZone('UTC'))->format('Ymd\THis\Z');
                $alarmCopy = nest_notify_copy([
                    'record_name' => (string)$row['name'],
                    'due_date' => $due,
                    'days_left' => $levelN,
                    'level' => $lv,
                    'backfill' => false,
                    'quota_summary' => '',
                ]);
                $alarmText = (string)$alarmCopy['title'];

                $lines[] = 'BEGIN:VALARM';
                $lines[] = 'ACTION:DISPLAY';
                $lines[] = 'DESCRIPTION:' . nest_notify_ics_escape($alarmText);
                $lines[] = 'TRIGGER;VALUE=DATE-TIME:' . $utcTrigger;
                $lines[] = 'END:VALARM';
            }
            $lines[] = 'END:VEVENT';
        }
    }

    $lines[] = 'END:VCALENDAR';

    $folded = [];
    foreach ($lines as $line) {
        $folded[] = nest_notify_ics_fold($line);
    }
    return implode("\r\n", $folded) . "\r\n";
}

/* =========================================================
   N3：渠道发送 / 日志与去重辅助 / Runner（CLI 与 Web 共用）
   ========================================================= */

/**
 * 脱敏日志消息：替换 SendKey / SMTP 密码及其 base64，压平换行并截断到 280 字。
 */
function nest_notify_redact(string $msg, array $secrets = []): string
{
    $key = (isset($secrets['scmaxKey']) && is_string($secrets['scmaxKey'])) ? $secrets['scmaxKey'] : '';
    if (strlen($key) >= 4) {
        $msg = str_replace($key, '***', $msg);
    }
    $pass = (isset($secrets['smtpPass']) && is_string($secrets['smtpPass'])) ? $secrets['smtpPass'] : '';
    if (strlen($pass) >= 4) {
        $msg = str_replace($pass, '***', $msg);
        $b64 = base64_encode($pass);
        if (strlen($b64) >= 6) {
            $msg = str_replace($b64, '***', $msg);
        }
    }
    $msg = str_replace(["\r\n", "\r", "\n"], ' ', $msg);
    $msg = trim($msg);
    if (function_exists('mb_substr')) {
        return mb_substr($msg, 0, 280, 'UTF-8');
    }
    return substr($msg, 0, 280);
}

/**
 * 写一条 notify_logs 并裁剪到最近 50 条（双数据库兼容，无同表子查询差异）。
 */
function nest_notify_log_write(PDO $pdo, array $fields, array $secrets = []): void
{
    $createdAt = (isset($fields['created_at']) && is_string($fields['created_at']) && $fields['created_at'] !== '')
        ? $fields['created_at']
        : nest_now();
    $channel = (isset($fields['channel']) && is_string($fields['channel']) && in_array($fields['channel'], ['scmax', 'mail'], true))
        ? $fields['channel']
        : 'scmax';
    $recordId = (isset($fields['record_id']) && is_string($fields['record_id'])) ? substr($fields['record_id'], 0, 80) : '';
    $recordNameRaw = (isset($fields['record_name']) && is_string($fields['record_name'])) ? $fields['record_name'] : '';
    $recordName = function_exists('mb_substr') ? mb_substr($recordNameRaw, 0, 190, 'UTF-8') : substr($recordNameRaw, 0, 190);
    $level = (isset($fields['level']) && is_string($fields['level'])) ? substr($fields['level'], 0, 4) : '';
    $dueDate = (isset($fields['due_date']) && is_string($fields['due_date'])) ? substr($fields['due_date'], 0, 10) : '';
    $kind = (isset($fields['kind']) && is_string($fields['kind']) && in_array($fields['kind'], ['remind', 'backfill', 'test'], true))
        ? $fields['kind']
        : 'remind';
    $ok = !empty($fields['ok']) ? 1 : 0;
    $statusCode = (array_key_exists('status_code', $fields) && $fields['status_code'] !== null) ? (int)$fields['status_code'] : null;
    $message = nest_notify_redact((isset($fields['message']) && is_string($fields['message'])) ? $fields['message'] : '', $secrets);

    $stmt = $pdo->prepare('INSERT INTO notify_logs (created_at, channel, record_id, record_name, level, due_date, kind, ok, status_code, message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $stmt->execute([$createdAt, $channel, $recordId, $recordName, $level, $dueDate, $kind, $ok, $statusCode, $message]);

    $minStmt = $pdo->query('SELECT MIN(id) FROM (SELECT id FROM notify_logs ORDER BY id DESC LIMIT 50) AS keep50');
    $minId = $minStmt ? $minStmt->fetchColumn() : false;
    if ($minId !== false && $minId !== null && $minId !== '') {
        $pdo->prepare('DELETE FROM notify_logs WHERE id < ?')->execute([(int)$minId]);
    }
}

/**
 * 发送成功后才写入四元组去重（唯一键冲突忽略）。
 */
function nest_notify_dedupe_insert(PDO $pdo, string $recordId, string $level, string $dueDate, string $channel): void
{
    $sql = (nest_driver() === 'sqlite')
        ? 'INSERT OR IGNORE INTO notify_dedupe (record_id, level, due_date, channel, sent_at) VALUES (?, ?, ?, ?, ?)'
        : 'INSERT IGNORE INTO notify_dedupe (record_id, level, due_date, channel, sent_at) VALUES (?, ?, ?, ?, ?)';
    $pdo->prepare($sql)->execute([$recordId, $level, $dueDate, $channel, nest_now()]);
}

/**
 * 最近日志（字段与设置页 payload 的 lastLogs 完全一致），limit 限制在 1–50。
 */
function nest_notify_recent_logs(PDO $pdo, int $limit = 8): array
{
    $limit = max(1, min(50, $limit));
    $rows = $pdo->query('SELECT created_at, channel, record_name, level, kind, ok, status_code, message FROM notify_logs ORDER BY id DESC LIMIT ' . $limit)->fetchAll(PDO::FETCH_ASSOC);
    $out = [];
    foreach ($rows as $r) {
        $out[] = [
            'created_at' => (string)$r['created_at'],
            'channel' => (string)$r['channel'],
            'record_name' => (string)$r['record_name'],
            'level' => (string)$r['level'],
            'kind' => (string)$r['kind'],
            'ok' => (int)$r['ok'],
            'status_code' => ($r['status_code'] === null) ? null : (int)$r['status_code'],
            'message' => (string)$r['message'],
        ];
    }
    return $out;
}

/**
 * Server酱 Max 发送（仅支持 scx- 开头的 Max；Bearer 头鉴权；按 HTTP 状态码处理，错误体不假定 JSON）。
 * 返回 ['ok','status','message','stopChannel','pushid']；绝不拼接原始响应体或密钥。
 */
function nest_notify_send_scmax(string $sendKey, string $title, string $body): array
{
    $fail = function (int $status, string $message, bool $stop, string $pushid = ''): array {
        return ['ok' => false, 'status' => $status, 'message' => $message, 'stopChannel' => $stop, 'pushid' => $pushid];
    };

    $key = trim($sendKey);
    if (preg_match('/^scx-(\d+)-[A-Za-z0-9]{24}$/', $key, $m) !== 1) {
        return $fail(0, 'SendKey 格式无效（仅支持 scx- 开头的 Server酱 Max）', true);
    }
    $uid = $m[1];
    if (!function_exists('curl_init')) {
        return $fail(0, '服务器缺少 curl 扩展，无法调用 Server酱 Max', false);
    }

    $url = 'https://' . $uid . '.max.ft07.com/v1/send';
    $cfg = nest_config();
    $base = (isset($cfg['notify_scmax_base']) && is_string($cfg['notify_scmax_base'])) ? trim($cfg['notify_scmax_base']) : '';
    if ($base !== '' && preg_match('/^https?:\/\/([A-Za-z0-9.\-]+)(?::([0-9]{1,5}))?(\/v1\/send)?$/', $base, $bm) === 1) {
        $portPart = isset($bm[2]) ? (string)$bm[2] : '';
        $portOk = ($portPart === '') ? true : ((int)$portPart >= 1 && (int)$portPart <= 65535);
        if ($portOk) {
            $url = (preg_match('/\/v1\/send$/', $base) === 1) ? $base : (rtrim($base, '/') . '/v1/send');
        }
    }

    $titleText = function_exists('mb_substr') ? mb_substr(trim($title), 0, 100, 'UTF-8') : substr(trim($title), 0, 100);
    if (trim($titleText) === '') {
        $titleText = 'Nest台账提醒';
    }
    if (function_exists('mb_strcut')) {
        $despText = mb_strcut($body, 0, 32768, 'UTF-8');
    } else {
        $cut = substr($body, 0, 32768);
        $len = strlen($cut);
        $i = $len - 1;
        $cont = 0;
        while ($i >= 0 && (ord($cut[$i]) & 0xC0) === 0x80) {
            $cont++;
            $i--;
        }
        if ($i >= 0) {
            $b = ord($cut[$i]);
            $need = 1;
            if (($b & 0xE0) === 0xC0) {
                $need = 2;
            } elseif (($b & 0xF0) === 0xE0) {
                $need = 3;
            } elseif (($b & 0xF8) === 0xF0) {
                $need = 4;
            }
            if ($cont + 1 < $need) {
                $cut = substr($cut, 0, $i);
            }
        }
        $despText = $cut;
    }
    $shortText = '';
    foreach (preg_split('/\r\n|\r|\n/', $body) as $line) {
        $line = trim((string)$line);
        if ($line !== '') {
            $shortText = function_exists('mb_substr') ? mb_substr($line, 0, 200, 'UTF-8') : substr($line, 0, 200);
            break;
        }
    }
    if ($shortText === '') {
        $shortText = $titleText;
    }

    $payload = ['title' => $titleText, 'desp' => $despText, 'short' => $shortText, 'tags' => ['Nest台账']];
    $payloadJson = json_encode($payload, JSON_UNESCAPED_UNICODE);
    if (!is_string($payloadJson)) {
        return $fail(0, 'SCMax 请求内容构造失败', false);
    }

    $ch = curl_init();
    if ($ch === false) {
        return $fail(0, '服务器缺少 curl 扩展，无法调用 Server酱 Max', false);
    }
    $respBody = '';
    $overflow = false;
    $hdrBytes = 0;
    $retryAfter = '';
    curl_setopt_array($ch, [
        CURLOPT_URL => $url,
        CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $key, 'Content-Type: application/json', 'Accept: application/json'],
        CURLOPT_POSTFIELDS => $payloadJson,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_RETURNTRANSFER => false,
        CURLOPT_HEADERFUNCTION => function ($ch, $line) use (&$hdrBytes, &$retryAfter) {
            $hdrBytes += strlen($line);
            if ($hdrBytes > 16384) {
                return 0;
            }
            if (stripos($line, 'Retry-After:') === 0) {
                $v = trim(substr($line, 12));
                if (preg_match('/^\d{1,6}$/', $v) === 1) {
                    $retryAfter = $v;
                }
            }
            return strlen($line);
        },
        CURLOPT_WRITEFUNCTION => function ($ch, $chunk) use (&$respBody, &$overflow) {
            if (strlen($respBody) + strlen($chunk) > 65536) {
                $overflow = true;
                return 0;
            }
            $respBody .= $chunk;
            return strlen($chunk);
        },
    ]);
    $execOk = curl_exec($ch);
    $httpStatus = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);

    if ($overflow || $hdrBytes > 16384) {
        return $fail($httpStatus, 'SCMax 响应异常（响应头或响应体超限）', false);
    }
    if ($execOk !== true) {
        return $fail($httpStatus, 'SCMax 网络连接失败或超时', false);
    }
    if ($httpStatus === 200) {
        $j = json_decode($respBody, true);
        if (is_array($j) && isset($j['pushid'], $j['message_id'])
            && is_scalar($j['pushid']) && is_scalar($j['message_id'])
            && trim((string)$j['pushid']) !== '' && trim((string)$j['message_id']) !== '') {
            return ['ok' => true, 'status' => 200, 'message' => 'SCMax 推送已受理成功', 'stopChannel' => false, 'pushid' => (string)$j['pushid']];
        }
        return $fail(200, 'SCMax 响应格式异常（HTTP 200 但缺少有效 pushid/message_id）', false);
    }
    if ($httpStatus === 400) {
        return $fail(400, 'SCMax 400 标题或正文格式不符（invalid_title / invalid_body）', false);
    }
    if ($httpStatus === 401) {
        return $fail(401, 'SCMax 401 invalid_key（SendKey 无效或不匹配）', true);
    }
    if ($httpStatus === 403) {
        return $fail(403, 'SCMax 403 权限或封禁错误（host_mismatch / key_disabled / forbidden）', true);
    }
    if ($httpStatus === 429) {
        $msg = $retryAfter !== ''
            ? ('SCMax 429 限流（Retry-After: ' . $retryAfter . '），本轮停止后续发送')
            : 'SCMax 429 限流，本轮停止后续发送';
        return $fail(429, $msg, true);
    }
    return $fail($httpStatus, 'SCMax HTTP ' . $httpStatus . ' 发送失败', false);
}

/**
 * 读取一行 SMTP 响应码（多行 250- 续行合并，最多 20 行）；只返回数字码，不暴露响应文本。
 */
function nest_notify_smtp_reply($fp): array
{
    for ($i = 0; $i < 20; $i++) {
        $line = @fgets($fp, 515);
        if ($line === false) {
            return ['code' => 0];
        }
        $meta = stream_get_meta_data($fp);
        if (!empty($meta['timed_out'])) {
            return ['code' => 0];
        }
        $line = rtrim((string)$line, "\r\n");
        if (strlen($line) < 3 || preg_match('/^\d{3}/', $line) !== 1) {
            return ['code' => 0];
        }
        $code = (int)substr($line, 0, 3);
        $sep = (strlen($line) > 3) ? $line[3] : ' ';
        if ($sep === '-') {
            continue;
        }
        return ['code' => $code];
    }
    return ['code' => 0];
}

function nest_notify_smtp_write($fp, string $data): bool
{
    $len = strlen($data);
    $sent = 0;
    while ($sent < $len) {
        $n = @fwrite($fp, substr($data, $sent));
        if ($n === false || $n === 0) {
            return false;
        }
        $sent += $n;
    }
    return true;
}

/**
 * 邮箱 SMTP 发送（零依赖 stream_socket_client；TLS 证书校验强制开启）。
 * 返回 ['ok','status','message','stopChannel']；SMTP 任何失败都 stopChannel=true（同轮共用配置）。
 */
function nest_notify_send_smtp(array $smtp, string $smtpPass, string $subject, string $body): array
{
    $fail = function (int $status, string $message): array {
        return ['ok' => false, 'status' => $status, 'message' => $message, 'stopChannel' => true];
    };
    if (!function_exists('stream_socket_client')) {
        return $fail(0, '服务器缺少 stream_socket_client 支持，无法发送邮件');
    }
    $host = trim((string)($smtp['host'] ?? ''));
    if ($host === '' || preg_match('/^[A-Za-z0-9.\-:]+$/', $host) !== 1) {
        return $fail(0, 'SMTP 主机格式不正确');
    }
    $port = isset($smtp['port']) ? (int)$smtp['port'] : 0;
    if ($port < 1 || $port > 65535) {
        return $fail(0, 'SMTP 端口无效');
    }
    $secure = isset($smtp['secure']) ? (string)$smtp['secure'] : '';
    if (!in_array($secure, ['ssl', 'starttls', 'none'], true)) {
        return $fail(0, 'SMTP 加密方式无效');
    }
    $to = str_replace(["\r", "\n"], '', (string)($smtp['to'] ?? ''));
    $from = str_replace(["\r", "\n"], '', (string)($smtp['from'] ?? ''));
    $user = str_replace(["\r", "\n"], '', (string)($smtp['user'] ?? ''));
    if (filter_var($to, FILTER_VALIDATE_EMAIL) === false) {
        return $fail(0, '收件邮箱格式不正确');
    }
    if (filter_var($from, FILTER_VALIDATE_EMAIL) === false) {
        return $fail(0, '发件人邮箱格式不正确');
    }

    $hostForUrl = $host;
    if (strpos($host, ':') !== false && strpos($host, '[') === false) {
        $hostForUrl = '[' . $host . ']';
    }
    $scheme = ($secure === 'ssl') ? 'ssl://' : 'tcp://';
    $ctx = stream_context_create([
        'ssl' => [
            'verify_peer' => true,
            'verify_peer_name' => true,
            'peer_name' => $host,
            'SNI_enabled' => true,
        ],
    ]);
    $errno = 0;
    $errstr = '';
    $fp = @stream_socket_client($scheme . $hostForUrl . ':' . $port, $errno, $errstr, 10, STREAM_CLIENT_CONNECT, $ctx);
    if ($fp === false) {
        return $fail(0, 'SMTP 连接超时/被拒绝（请检查主机与端口）');
    }
    stream_set_timeout($fp, 10);

    try {
        $r = nest_notify_smtp_reply($fp);
        if ($r['code'] !== 220) {
            $c = $r['code'];
            return $fail($c, $c === 0 ? 'SMTP 连接读取超时/中断' : ('SMTP ' . $c . ' 服务未就绪（greeting 非 220）'));
        }
        if (!nest_notify_smtp_write($fp, "EHLO nest-ledger.local\r\n")) {
            return $fail(0, 'SMTP 连接读取超时/中断');
        }
        $r = nest_notify_smtp_reply($fp);
        if ($r['code'] !== 250) {
            $c = $r['code'];
            return $fail($c, $c === 0 ? 'SMTP 连接读取超时/中断' : ('SMTP ' . $c . ' EHLO 握手失败'));
        }
        if ($secure === 'starttls') {
            if (!nest_notify_smtp_write($fp, "STARTTLS\r\n")) {
                return $fail(0, 'SMTP 连接读取超时/中断');
            }
            $r = nest_notify_smtp_reply($fp);
            if ($r['code'] !== 220) {
                $c = $r['code'];
                return $fail($c, $c === 0 ? 'SMTP 连接读取超时/中断' : ('SMTP ' . $c . ' STARTTLS 指令被拒'));
            }
            if (@stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT) !== true) {
                return $fail(0, 'SMTP TLS 证书校验失败或加密握手失败');
            }
            if (!nest_notify_smtp_write($fp, "EHLO nest-ledger.local\r\n")) {
                return $fail(0, 'SMTP 连接读取超时/中断');
            }
            $r = nest_notify_smtp_reply($fp);
            if ($r['code'] !== 250) {
                $c = $r['code'];
                return $fail($c, $c === 0 ? 'SMTP 连接读取超时/中断' : ('SMTP ' . $c . ' EHLO 握手失败'));
            }
        }
        if ($user !== '') {
            if (!nest_notify_smtp_write($fp, "AUTH LOGIN\r\n")) {
                return $fail(0, 'SMTP 认证阶段连接中断');
            }
            $r = nest_notify_smtp_reply($fp);
            if ($r['code'] !== 334) {
                $c = $r['code'];
                return $fail($c, $c > 0 ? ('SMTP ' . $c . ' 认证失败（请检查 SMTP 账号或授权码）') : 'SMTP 认证阶段连接中断');
            }
            if (!nest_notify_smtp_write($fp, base64_encode($user) . "\r\n")) {
                return $fail(0, 'SMTP 认证阶段连接中断');
            }
            $r = nest_notify_smtp_reply($fp);
            if ($r['code'] !== 334) {
                $c = $r['code'];
                return $fail($c, $c > 0 ? ('SMTP ' . $c . ' 认证失败（请检查 SMTP 账号或授权码）') : 'SMTP 认证阶段连接中断');
            }
            if (!nest_notify_smtp_write($fp, base64_encode($smtpPass) . "\r\n")) {
                return $fail(0, 'SMTP 认证阶段连接中断');
            }
            $r = nest_notify_smtp_reply($fp);
            if ($r['code'] !== 235) {
                $c = $r['code'];
                return $fail($c, $c > 0 ? ('SMTP ' . $c . ' 认证失败（请检查 SMTP 账号或授权码）') : 'SMTP 认证阶段连接中断');
            }
        }
        if (!nest_notify_smtp_write($fp, 'MAIL FROM:<' . $from . ">\r\n")) {
            return $fail(0, 'SMTP 连接读取超时/中断');
        }
        $r = nest_notify_smtp_reply($fp);
        if ($r['code'] !== 250) {
            $c = $r['code'];
            return $fail($c, $c === 0 ? 'SMTP 连接读取超时/中断' : ('SMTP ' . $c . ' 发件人地址被拒'));
        }
        if (!nest_notify_smtp_write($fp, 'RCPT TO:<' . $to . ">\r\n")) {
            return $fail(0, 'SMTP 连接读取超时/中断');
        }
        $r = nest_notify_smtp_reply($fp);
        if ($r['code'] !== 250 && $r['code'] !== 251) {
            $c = $r['code'];
            return $fail($c, $c === 0 ? 'SMTP 连接读取超时/中断' : ('SMTP ' . $c . ' 收件人地址被拒'));
        }
        if (!nest_notify_smtp_write($fp, "DATA\r\n")) {
            return $fail(0, 'SMTP 连接读取超时/中断');
        }
        $r = nest_notify_smtp_reply($fp);
        if ($r['code'] !== 354) {
            $c = $r['code'];
            return $fail($c, $c === 0 ? 'SMTP 连接读取超时/中断' : ('SMTP ' . $c . ' DATA 指令被拒'));
        }

        $dateStr = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('r');
        $msgId = bin2hex(random_bytes(16));
        $headerLines = [
            'From: <' . $from . '>',
            'To: <' . $to . '>',
            'Subject: =?UTF-8?B?' . base64_encode($subject) . '?=',
            'Date: ' . $dateStr,
            'Message-ID: <' . $msgId . '@nest-ledger.local>',
            'MIME-Version: 1.0',
            'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: base64',
        ];
        $normalizedBody = preg_replace('/\r\n|\r|\n/', "\r\n", $body);
        if (!is_string($normalizedBody)) {
            $normalizedBody = $body;
        }
        $bodyB64 = rtrim(chunk_split(base64_encode((string)$normalizedBody), 76, "\r\n"), "\r\n");
        $mailData = implode("\r\n", $headerLines) . "\r\n\r\n" . $bodyB64 . "\r\n.\r\n";
        if (!nest_notify_smtp_write($fp, $mailData)) {
            return $fail(0, 'SMTP 连接读取超时/中断');
        }
        $r = nest_notify_smtp_reply($fp);
        if ($r['code'] !== 250) {
            $c = $r['code'];
            return $fail($c, $c === 0 ? 'SMTP 连接读取超时/中断' : ('SMTP ' . $c . ' 邮件正文投递失败'));
        }
        @nest_notify_smtp_write($fp, "QUIT\r\n");
        @fgets($fp, 515);
        return ['ok' => true, 'status' => 250, 'message' => 'SMTP 发送成功（' . $r['code'] . '）', 'stopChannel' => false];
    } finally {
        if (is_resource($fp)) {
            @fclose($fp);
        }
    }
}

/**
 * 到期通知 Runner（CLI 与 Web 共用）：owner 锁 → 时间窗 → 候选 → 发送 → 日志/去重/熔断。
 * 不输出、不 exit、不抛未捕获异常（锁获取失败时返回 locked=true）。
 */
function nest_notify_run(PDO $pdo, ?DateTimeImmutable $nowOverride = null, bool $dryRun = false): array
{
    $summary = [
        'ranAt' => nest_now(),
        'now' => '',
        'tz' => 'Asia/Shanghai',
        'sendTime' => '09:00',
        'locked' => false,
        'beforeSendTime' => false,
        'dryRun' => $dryRun,
        'selected' => 0,
        'sent' => ['scmax' => 0, 'mail' => 0],
        'failed' => ['scmax' => 0, 'mail' => 0],
        'skipped' => 0,
        'dryRunCandidates' => [],
    ];

    $linkUrl = nest_notify_abs_url('index.html#/ledger');
    $lockGuard = ['pdo' => $pdo, 'owner' => null, 'held' => false];
    register_shutdown_function(function () use (&$lockGuard) {
        if (empty($lockGuard['held']) || empty($lockGuard['owner'])) {
            return;
        }
        try {
            $st = $lockGuard['pdo']->prepare('DELETE FROM notify_locks WHERE name = ? AND owner = ?');
            $st->execute(['run', (string)$lockGuard['owner']]);
        } catch (Throwable $e) {
            /* shutdown 兜底不抛异常、不输出 */
        }
        $lockGuard['held'] = false;
    });

    $owner = bin2hex(random_bytes(16));
    $acquired = false;
    try {
        $pdo->prepare('DELETE FROM notify_locks WHERE name = ? AND locked_at < ?')
            ->execute(['run', gmdate('Y-m-d\TH:i:s\Z', time() - 1800)]);
    } catch (Throwable $e) {
        /* 清理陈旧锁失败不阻断后续抢锁 */
    }
    try {
        $pdo->prepare('INSERT INTO notify_locks (name, owner, locked_at) VALUES (?, ?, ?)')
            ->execute(['run', $owner, nest_now()]);
        $acquired = true;
        $lockGuard['owner'] = $owner;
        $lockGuard['held'] = true;
    } catch (Throwable $e) {
        $acquired = false;
    }
    if (!$acquired) {
        $summary['locked'] = true;
        return $summary;
    }

    try {
        $settings = nest_notify_get_settings($pdo);
        $tzName = (isset($settings['tz']) && is_string($settings['tz']) && trim($settings['tz']) !== '') ? $settings['tz'] : 'Asia/Shanghai';
        try {
            $tzObj = new DateTimeZone($tzName);
        } catch (Throwable $e) {
            $tzName = 'Asia/Shanghai';
            $tzObj = new DateTimeZone($tzName);
        }
        $baseNow = ($nowOverride !== null) ? $nowOverride : new DateTimeImmutable('now');
        $nowLocal = $baseNow->setTimezone($tzObj);
        $summary['now'] = $nowLocal->format('Y-m-d H:i');
        $summary['tz'] = $tzName;
        $summary['sendTime'] = (string)$settings['sendTime'];

        $chSc = !empty($settings['channels']['scmax']);
        $chMail = !empty($settings['channels']['mail']);
        $before = ($nowLocal->format('H:i') < (string)$settings['sendTime']);
        $summary['beforeSendTime'] = $before;
        if ($before || (!$chSc && !$chMail)) {
            return $summary;
        }

        $cands = [
            'scmax' => $chSc ? nest_notify_candidates($pdo, $settings, $nowLocal, 'scmax') : [],
            'mail' => $chMail ? nest_notify_candidates($pdo, $settings, $nowLocal, 'mail') : [],
        ];
        $summary['selected'] = count($cands['scmax']) + count($cands['mail']);

        if ($dryRun) {
            foreach (['scmax', 'mail'] as $channel) {
                foreach ($cands[$channel] as $c) {
                    $c['channel'] = $channel;
                    $summary['dryRunCandidates'][] = $c;
                }
            }
            return $summary;
        }

        $hasCandidates = (count($cands['scmax']) + count($cands['mail'])) > 0;
        $secrets = $hasCandidates ? nest_notify_get_secrets_safe($pdo) : ['scmaxKey' => '', 'smtpPass' => ''];
        $smtp = nest_notify_smtp_get($pdo);

        foreach (['scmax', 'mail'] as $channel) {
            $list = $cands[$channel];
            foreach ($list as $idx => $cand) {
                $copy = nest_notify_copy($cand, $linkUrl);
                if ($channel === 'scmax') {
                    $res = nest_notify_send_scmax((string)$secrets['scmaxKey'], (string)$copy['title'], (string)$copy['body']);
                } else {
                    $res = nest_notify_send_smtp($smtp, (string)$secrets['smtpPass'], (string)$copy['title'], (string)$copy['body']);
                }
                $kind = !empty($cand['backfill']) ? 'backfill' : 'remind';
                $okFlag = !empty($res['ok']);
                $statusNum = ((int)$res['status'] > 0) ? (int)$res['status'] : 0;
                $logFields = [
                    'channel' => $channel,
                    'record_id' => (string)$cand['record_id'],
                    'record_name' => (string)$cand['record_name'],
                    'level' => (string)$cand['level'],
                    'due_date' => (string)$cand['due_date'],
                    'kind' => $kind,
                    'ok' => $okFlag ? 1 : 0,
                    'status_code' => ($statusNum > 0) ? $statusNum : null,
                    'message' => (string)$res['message'],
                ];
                if ($okFlag) {
                    nest_notify_dedupe_insert($pdo, (string)$cand['record_id'], (string)$cand['level'], (string)$cand['due_date'], $channel);
                    if ($logFields['status_code'] === null) {
                        $logFields['status_code'] = ($channel === 'scmax') ? 200 : 250;
                    }
                    nest_notify_log_write($pdo, $logFields, $secrets);
                    $summary['sent'][$channel]++;
                } else {
                    nest_notify_log_write($pdo, $logFields, $secrets);
                    $summary['failed'][$channel]++;
                    if (!empty($res['stopChannel'])) {
                        $summary['skipped'] += max(0, count($list) - $idx - 1);
                        break;
                    }
                }
            }
        }
        return $summary;
    } finally {
        if ($acquired) {
            try {
                $pdo->prepare('DELETE FROM notify_locks WHERE name = ? AND owner = ?')->execute(['run', $owner]);
                $lockGuard['held'] = false;
            } catch (Throwable $e) {
                error_log('[nest] notify unlock failed');
            }
        }
    }
}
