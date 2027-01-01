<?php
/**
 * Nest台账 · 到期通知入口（N3）
 *
 * 两种运行方式：
 * - CLI（服务器计划任务主路，无需登录）：php api/notify.php [--now "YYYY-MM-DD HH:MM"] [--dry-run]
 *   输出固定两行摘要（NEST_NOTIFY ... / summary ...），--dry-run 追加候选行；正常路径退出码 0，参数错误 1。
 * - Web（备用兜底，凭独立 trigger token）：GET/POST /api/notify.php?token=<64hex>
 *   无 / 空 / 错 / 数组 token 一律 404 空 body（不启会话、无 Set-Cookie）；非 GET/POST 405 空 body；
 *   命中后忽略 URL 上的 now / dryRun 参数，固定实时执行，仅返回 8 个顶层键的计数摘要。
 *
 * 本文件为薄入口：SQL 与发送逻辑全在 notify-core.php，异常只记类名、不回显原文与密钥。
 */

declare(strict_types=1);

ini_set('display_errors', '0');

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/notify-core.php';

if (PHP_SAPI === 'cli') {
    $dryRunArg = false;
    $nowArg = null;
    $argError = '';
    $cliArgs = isset($argv) && is_array($argv) ? array_slice($argv, 1) : [];
    $argCount = count($cliArgs);
    for ($i = 0; $i < $argCount; $i++) {
        $arg = (string)$cliArgs[$i];
        if ($arg === '--dry-run') {
            $dryRunArg = true;
        } elseif ($arg === '--now') {
            if ($i + 1 >= $argCount) {
                $argError = '参数错误：--now 缺少时间值（格式 YYYY-MM-DD HH:MM）';
                break;
            }
            $i++;
            $nowArg = (string)$cliArgs[$i];
        } elseif (strpos($arg, '--now=') === 0) {
            $nowArg = substr($arg, 6);
        } else {
            $argError = '参数错误：未知参数 ' . $arg;
            break;
        }
    }
    if ($argError !== '') {
        fwrite(STDERR, $argError . "\n");
        exit(1);
    }

    try {
        $pdo = nest_db();
        $settings = nest_notify_get_settings($pdo);
        $tzName = (isset($settings['tz']) && is_string($settings['tz']) && trim($settings['tz']) !== '') ? $settings['tz'] : 'Asia/Shanghai';
        try {
            $tzObj = new DateTimeZone($tzName);
        } catch (Throwable $e) {
            $tzObj = new DateTimeZone('Asia/Shanghai');
        }
        $nowObj = null;
        if ($nowArg !== null) {
            $valid = (preg_match('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/', $nowArg) === 1);
            $dt = false;
            if ($valid) {
                $dt = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $nowArg, $tzObj);
            }
            if ($dt === false || $dt->format('Y-m-d H:i') !== $nowArg) {
                fwrite(STDERR, "参数错误：--now 需为真实有效的 YYYY-MM-DD HH:MM 时间\n");
                exit(1);
            }
            $nowObj = $dt;
        }
        $summary = nest_notify_run($pdo, $nowObj, $dryRunArg);
        echo 'NEST_NOTIFY ranAt=' . (string)$summary['ranAt']
            . ' now=' . (string)$summary['now']
            . ' tz=' . (string)$summary['tz']
            . ' sendTime=' . (string)$summary['sendTime']
            . ' locked=' . (!empty($summary['locked']) ? '1' : '0')
            . ' dryRun=' . (!empty($summary['dryRun']) ? '1' : '0')
            . ' beforeSendTime=' . (!empty($summary['beforeSendTime']) ? '1' : '0') . "\n";
        echo 'summary selected=' . (int)$summary['selected']
            . ' sent_scmax=' . (int)$summary['sent']['scmax']
            . ' sent_mail=' . (int)$summary['sent']['mail']
            . ' failed_scmax=' . (int)$summary['failed']['scmax']
            . ' failed_mail=' . (int)$summary['failed']['mail']
            . ' skipped=' . (int)$summary['skipped'] . "\n";
        if ($dryRunArg) {
            $shown = 0;
            foreach ($summary['dryRunCandidates'] as $cand) {
                if ($shown >= 100) {
                    break;
                }
                echo 'candidate channel=' . (string)$cand['channel']
                    . ' record_id=' . (string)$cand['record_id']
                    . ' level=' . (string)$cand['level']
                    . ' due_date=' . (string)$cand['due_date']
                    . ' backfill=' . (!empty($cand['backfill']) ? '1' : '0') . "\n";
                $shown++;
            }
        }
        exit(0);
    } catch (Throwable $e) {
        error_log('[nest] notify cli error: ' . get_class($e));
        $msg = $e instanceof RuntimeException ? $e->getMessage() : '';
        if (strpos($msg, 'app_secret_unavailable:') === 0) {
            $rawReason = substr($msg, strlen('app_secret_unavailable:'));
            $reasonMap = ['unconfigured' => '未配置密钥', 'unreadable' => '密钥文件无法读取', 'too_short' => '密钥长度不足32位'];
            $reasonLabel = isset($reasonMap[$rawReason]) ? $reasonMap[$rawReason] . '（' . $rawReason . '）' : ('未知原因（' . $rawReason . '）');
            fwrite(STDERR, "通知未执行：CLI 未读取到服务器 app_secret，原因：" . $reasonLabel . "。请为计划任务配置 NEST_SECRET_FILE（推荐根外密钥文件）或 NEST_APP_SECRET，且必须与网站加密密钥一致；本次未发送任何消息，运行锁已安全释放\n");
            exit(1);
        }
        if ($msg === 'app_secret_mismatch') {
            fwrite(STDERR, "通知未执行：CLI 的 app_secret 与网站加密密钥不匹配，无法解密已保存的通知凭据。请核对计划任务的 NEST_SECRET_FILE / NEST_APP_SECRET 是否与网站使用的密钥完全一致；本次未发送任何消息，运行锁已安全释放\n");
            exit(1);
        }
        fwrite(STDERR, "通知执行失败（内部错误），请检查数据库与服务配置\n");
        exit(1);
    }
}

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
if ($method !== 'GET' && $method !== 'POST') {
    http_response_code(405);
    header('Cache-Control: no-store, max-age=0');
    exit;
}

$token = (isset($_GET['token']) && is_string($_GET['token'])) ? $_GET['token'] : '';

try {
    $pdo = nest_db();
    if (!nest_notify_token_ok($pdo, 'trigger', $token)) {
        http_response_code(404);
        header('Cache-Control: no-store, max-age=0');
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: no-referrer');
        exit;
    }
    $summary = nest_notify_run($pdo, null, false);
    nest_json([
        'ok' => true,
        'ranAt' => (string)$summary['ranAt'],
        'now' => (string)$summary['now'],
        'sent' => ['scmax' => (int)$summary['sent']['scmax'], 'mail' => (int)$summary['sent']['mail']],
        'failed' => ['scmax' => (int)$summary['failed']['scmax'], 'mail' => (int)$summary['failed']['mail']],
        'skipped' => (int)$summary['skipped'],
        'locked' => (bool)$summary['locked'],
        'dryRun' => false,
    ]);
} catch (Throwable $e) {
    error_log('[nest] notify web error: ' . get_class($e));
    nest_fail('通知执行暂时失败', 500);
}
