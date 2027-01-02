<?php
/**
 * Nest台账 · 备份接口（需要登录 + CSRF）
 * GET                                                             405（已下线，改由导出弹窗 POST 导出）
 * POST {action:'export', password, format:'encrypted'|'plain', passphrase?, ackPlain?}
 * POST {action:'decrypt', passphrase, envelope}   （失败计入 login_attempts 双维度限流）
 * POST {action:'import', mode:'merge'|'replace', records:[...]}
 */

declare(strict_types=1);

require __DIR__ . '/bootstrap.php';

/* 加密备份（.nestbak 信封）参数：KDF / 体积上限 / 密码长度集中定义 */
const NEST_BACKUP_KDF_ITER = 600000;
const NEST_BACKUP_KDF_MIN_ITER = 100000;
const NEST_BACKUP_KDF_MAX_ITER = 1000000;
const NEST_BACKUP_PASSPHRASE_MIN = 8;
const NEST_BACKUP_PASSPHRASE_MAX = 128;
/* Base64 解码后的密文上限（20 MB；覆盖 NEST_MAX_BODY 5 MB 请求体内的加密包） */
const NEST_BACKUP_MAX_DATA_BYTES = 20971520;
const NEST_BACKUP_DECRYPT_ERROR = '导出密码不正确或文件已损坏';

nest_start_session();
$method = nest_method();

/* GET 导出已下线：必须在 nest_require_auth() 之前判断，未登录 GET 同样返回 405（不返回数据、不泄露登录态） */
if ($method === 'GET') {
    nest_fail('请使用导出按钮重新导出', 405);
}
if ($method !== 'POST') {
    nest_fail('不支持的请求方法', 405);
}

$user = nest_require_auth();
nest_require_csrf();
$pdo = nest_db();
$body = nest_body();
$action = isset($body['action']) && is_string($body['action']) ? $body['action'] : '';

/* =========================================================
   备份导出 / 解密辅助
   ========================================================= */
/** 全部记录（含明文密钥，仅用于生成导出内容 / 加密前内存） */
function nest_backup_collect(PDO $pdo): array
{
    $rows = $pdo->query('SELECT * FROM records ORDER BY created_at DESC, id ASC')->fetchAll();
    $records = [];
    foreach ($rows as $row) {
        $rec = nest_row_to_record($row);
        unset($rec['hasKey'], $rec['keyMask']);
        $rec['apiKey'] = nest_decrypt((string)$row['api_key_enc']);
        $records[] = $rec;
    }
    return $records;
}

/** 明文 payload（沿用旧导出结构） */
function nest_backup_payload(array $records, string $exportedAt): array
{
    return [
        'app' => 'nest-ledger',
        'version' => 1,
        'exportedAt' => $exportedAt,
        'count' => count($records),
        'records' => $records,
    ];
}

/** 生成 .nestbak 加密信封：KDF PBKDF2-SHA256（600000 次、随机 salt 16B）+ AES-256-GCM（随机 iv 12B、tag 16B） */
function nest_backup_envelope(array $payload, string $passphrase): array
{
    $json = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        nest_fail('导出内容编码失败', 500);
    }
    $salt = random_bytes(16);
    $iv = random_bytes(12);
    $key = hash_pbkdf2('sha256', $passphrase, $salt, NEST_BACKUP_KDF_ITER, 32, true);
    $tag = '';
    $cipher = openssl_encrypt($json, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag, '', 16);
    if ($cipher === false || strlen($tag) !== 16) {
        nest_fail('加密备份失败', 500);
    }
    return [
        'app' => 'nest-ledger',
        'format' => 'encrypted-backup',
        'version' => 2,
        'exportedAt' => (string)($payload['exportedAt'] ?? ''),
        'count' => (int)($payload['count'] ?? 0),
        'kdf' => ['alg' => 'pbkdf2-sha256', 'iter' => NEST_BACKUP_KDF_ITER, 'salt' => base64_encode($salt)],
        'cipher' => ['alg' => 'aes-256-gcm', 'iv' => base64_encode($iv), 'tag' => base64_encode($tag)],
        'data' => base64_encode($cipher),
    ];
}

/**
 * 校验信封并解密：结构 / 长度不符或解密失败、明文不是合法 payload 一律返回 null
 * （调用方统一返回固定文案，不区分失败原因，避免成为口令探测预言机）。
 */
function nest_backup_decrypt(array $envelope, string $passphrase): ?array
{
    if (($envelope['format'] ?? '') !== 'encrypted-backup') {
        return null;
    }
    if (!isset($envelope['version']) || $envelope['version'] !== 2) {
        return null;
    }
    $kdf = $envelope['kdf'] ?? null;
    $cipher = $envelope['cipher'] ?? null;
    if (!is_array($kdf) || !is_array($cipher)) {
        return null;
    }
    if (($kdf['alg'] ?? '') !== 'pbkdf2-sha256' || ($cipher['alg'] ?? '') !== 'aes-256-gcm') {
        return null;
    }
    $iter = $kdf['iter'] ?? null;
    if (!is_int($iter) || $iter < NEST_BACKUP_KDF_MIN_ITER || $iter > NEST_BACKUP_KDF_MAX_ITER) {
        return null;
    }
    $saltRaw = $kdf['salt'] ?? null;
    $ivRaw = $cipher['iv'] ?? null;
    $tagRaw = $cipher['tag'] ?? null;
    $dataRaw = $envelope['data'] ?? null;
    if (!is_string($saltRaw) || !is_string($ivRaw) || !is_string($tagRaw) || !is_string($dataRaw)) {
        return null;
    }
    $salt = base64_decode($saltRaw, true);
    $iv = base64_decode($ivRaw, true);
    $tag = base64_decode($tagRaw, true);
    $data = base64_decode($dataRaw, true);
    if ($salt === false || strlen($salt) !== 16) {
        return null;
    }
    if ($iv === false || strlen($iv) !== 12) {
        return null;
    }
    if ($tag === false || strlen($tag) !== 16) {
        return null;
    }
    if ($data === false || $data === '' || strlen($data) > NEST_BACKUP_MAX_DATA_BYTES) {
        return null;
    }
    if ($passphrase === '') {
        return null;
    }
    $key = hash_pbkdf2('sha256', $passphrase, $salt, $iter, 32, true);
    $plain = openssl_decrypt($data, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    if ($plain === false) {
        return null;
    }
    $parsed = json_decode($plain, true);
    if (!is_array($parsed) || !isset($parsed['records']) || !is_array($parsed['records'])) {
        return null;
    }
    return $parsed;
}

/* =========================================================
   export：当前登录密码二次验证（失败计入双维度限流）+ 默认加密
   ========================================================= */
if ($action === 'export') {
    $rawFormat = isset($body['format']) && is_string($body['format']) ? $body['format'] : 'encrypted';
    if ($rawFormat !== 'encrypted' && $rawFormat !== 'plain') {
        nest_fail('未知的导出格式', 400);
    }
    $format = $rawFormat;

    /* 与登录 / 再验证共用 login_attempts：校验密码前先做 IP + 用户名双维度锁定检查 */
    $lc = nest_login_cfg();
    $ip = nest_client_ip();
    $username = (string)$user['username'];
    nest_login_cleanup($pdo, $lc);
    $lock = nest_login_lock_status($pdo, $ip, $username, $lc);
    if ($lock !== null) {
        nest_audit('lockout', $lock . ':' . $username);
        nest_fail('尝试次数过多，请稍后再试', 429, ['code' => 'rate_limited']);
    }

    $password = isset($body['password']) && is_string($body['password']) ? $body['password'] : '';
    if (!nest_verify_current_password($pdo, (int)$user['id'], $password)) {
        nest_login_record_attempt($pdo, $ip, $username, false);
        nest_audit('export_fail', 'bad_password');
        usleep(350000);
        nest_fail('当前密码不正确', 403, ['code' => 'bad_password']);
    }

    if ($format === 'encrypted') {
        $passphrase = isset($body['passphrase']) && is_string($body['passphrase']) ? $body['passphrase'] : '';
        $len = function_exists('mb_strlen') ? mb_strlen($passphrase, 'UTF-8') : strlen($passphrase);
        if ($len < NEST_BACKUP_PASSPHRASE_MIN || $len > NEST_BACKUP_PASSPHRASE_MAX) {
            nest_fail('导出密码需为 ' . NEST_BACKUP_PASSPHRASE_MIN . '–' . NEST_BACKUP_PASSPHRASE_MAX . ' 个字符', 400);
        }
    } else {
        if (!nest_bool($body['ackPlain'] ?? false)) {
            nest_fail('导出明文备份需要确认风险', 400);
        }
    }

    $records = nest_backup_collect($pdo);
    $exportedAt = nest_now();
    $payload = nest_backup_payload($records, $exportedAt);
    nest_state_set($pdo, 'lastExportAt', $exportedAt);
    nest_audit('export_ok', 'format=' . $format . ';count=' . count($records));
    $baseName = 'nest-ledger-backup-' . date('Y-m-d-Hi');

    if ($format === 'encrypted') {
        $envelope = nest_backup_envelope($payload, $passphrase);
        $filename = $baseName . '.nestbak';
        header('Content-Disposition: attachment; filename="' . $filename . '"');
        nest_json(['ok' => true, 'format' => 'encrypted', 'filename' => $filename, 'envelope' => $envelope]);
    }
    $filename = $baseName . '.json';
    header('Content-Disposition: attachment; filename="' . $filename . '"');
    nest_json(['ok' => true, 'format' => 'plain', 'filename' => $filename, 'payload' => $payload]);
}

/* =========================================================
   decrypt：校验信封并解密，返回明文 payload（不写库）
   与登录 / 再验证 / 导出二次验证共用 login_attempts 双维度限流（ROADMAP §1.1）
   ========================================================= */
if ($action === 'decrypt') {
    $lc = nest_login_cfg();
    $ip = nest_client_ip();
    $username = (string)$user['username'];
    nest_login_cleanup($pdo, $lc);
    $lock = nest_login_lock_status($pdo, $ip, $username, $lc);
    if ($lock !== null) {
        nest_audit('lockout', $lock . ':' . $username);
        nest_fail('尝试次数过多，请稍后再试', 429, ['code' => 'rate_limited']);
    }

    $passphrase = isset($body['passphrase']) && is_string($body['passphrase']) ? $body['passphrase'] : '';
    $envelope = isset($body['envelope']) && is_array($body['envelope']) ? $body['envelope'] : null;
    $plain = $envelope !== null ? nest_backup_decrypt($envelope, $passphrase) : null;
    if ($plain === null) {
        nest_login_record_attempt($pdo, $ip, $username, false);
        nest_audit('decrypt_fail', 'auth');
        usleep(350000);
        nest_fail(NEST_BACKUP_DECRYPT_ERROR, 400);
    }
    $records = array_values($plain['records']);
    $exportedAt = isset($plain['exportedAt']) && is_string($plain['exportedAt']) ? $plain['exportedAt'] : '';
    if ($exportedAt === '' && isset($envelope['exportedAt']) && is_string($envelope['exportedAt'])) {
        $exportedAt = $envelope['exportedAt'];
    }
    nest_json([
        'ok' => true,
        'payload' => [
            'app' => 'nest-ledger',
            'version' => 1,
            'exportedAt' => $exportedAt,
            'count' => count($records),
            'records' => $records,
        ],
    ]);
}

/* =========================================================
   import：保持旧结构与兼容；失败不返回数据库异常原文（L-4）
   ========================================================= */
if ($action === 'import') {
    $mode = (string)($body['mode'] ?? 'merge') === 'replace' ? 'replace' : 'merge';
    $list = $body['records'] ?? null;
    if (!is_array($list) || !$list) {
        nest_fail('没有可导入的记录', 400);
    }
    if (count($list) > 5000) {
        nest_fail('单次导入上限 5000 条', 400);
    }

    $added = 0;
    $updated = 0;
    $skipped = 0;

    try {
        $pdo->beginTransaction();
        if ($mode === 'replace') {
            $pdo->exec('DELETE FROM probe_logs');
            $pdo->exec('DELETE FROM records');
        }
        foreach ($list as $item) {
            if (!is_array($item)) {
                $skipped++;
                continue;
            }
            $id = nest_str($item['id'] ?? '', 80);
            $existing = ($mode === 'merge' && $id !== '' && preg_match('/^[A-Za-z0-9_-]{1,80}$/', $id))
                ? nest_fetch_record($pdo, $id)
                : null;
            $data = nest_validate_record($item, $existing);
            if ($existing) {
                $data['id'] = $id;
                $hasKeyField = array_key_exists('apiKey', $item) && is_string($item['apiKey']);
                if ($hasKeyField) {
                    $plain = nest_str($item['apiKey'], 500);
                    nest_update_record($pdo, $data, nest_encrypt($plain), nest_mask($plain));
                } else {
                    nest_update_record($pdo, $data, null, null);
                }
                /* 接入地址 / 密钥 / 类型变化后，旧的最接近一次接通测试结果失效（历史日志保留） */
                if ((string)$existing['category'] !== 'relay' || (string)$existing['endpoint'] !== (string)$data['endpoint'] || $hasKeyField) {
                    nest_clear_probe_result($pdo, $id);
                }
                $updated++;
            } else {
                if (nest_fetch_record($pdo, $data['id'])) {
                    $data['id'] = 'r' . bin2hex(random_bytes(8));
                }
                $plain = isset($item['apiKey']) && is_string($item['apiKey']) ? nest_str($item['apiKey'], 500) : '';
                nest_insert_record($pdo, $data, nest_encrypt($plain), nest_mask($plain));
                $added++;
            }
        }
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error_log('[nest] import failed: ' . $e->getMessage());
        nest_fail('导入失败，请检查文件内容后重试', 500);
    }

    nest_audit('import', 'mode=' . $mode . ';total=' . count($list) . ';added=' . $added . ';updated=' . $updated);
    nest_json([
        'ok' => true,
        'mode' => $mode,
        'total' => count($list),
        'added' => $added,
        'updated' => $updated,
        'skipped' => $skipped,
    ]);
}

nest_fail('未知的操作', 400);
