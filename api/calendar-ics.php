<?php
/**
 * Nest台账 · 公开日历订阅端点（N2）
 *
 * 公开只读：凭 64 位十六进制 ics token 访问（与 trigger token 独立）。
 * - 仅允许 GET；非 GET 返回 405 空 body。
 * - 无 token / 空 token / 错误 token / 数组 token 一律 404 空 body，不暴露端点存在性。
 * - 不启动会话（响应无 Set-Cookie），不需要登录态与 CSRF。
 * - 只读数据库并生成 ICS，不写 records / notify_dedupe / notify_logs / audit_logs。
 * - 成功响应 text/calendar; charset=utf-8，Cache-Control no-store。
 * - 未预期异常只记录异常类名，不回显异常原文与 token。
 */

declare(strict_types=1);

ini_set('display_errors', '0');

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/notify-core.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
if ($method !== 'GET') {
    http_response_code(405);
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    exit;
}

/* 数组型参数（?token[]=x）不得进入字符串函数：统一按空 token 处理为 404 */
$token = (isset($_GET['token']) && is_string($_GET['token'])) ? $_GET['token'] : '';

try {
    $pdo = nest_db();
    if (!nest_notify_token_ok($pdo, 'ics', $token)) {
        http_response_code(404);
        header('Cache-Control: no-store, max-age=0');
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: no-referrer');
        exit;
    }

    $settings = nest_notify_get_settings($pdo);
    $tzName = (isset($settings['tz']) && is_string($settings['tz']) && trim($settings['tz']) !== '')
        ? $settings['tz']
        : 'Asia/Shanghai';
    try {
        $tzObj = new DateTimeZone($tzName);
    } catch (Throwable $e) {
        $tzObj = new DateTimeZone('Asia/Shanghai');
    }
    $now = new DateTimeImmutable('now', $tzObj);
    $ics = nest_notify_ics_build($pdo, $settings, $now);

    http_response_code(200);
    header('Content-Type: text/calendar; charset=utf-8');
    header('Content-Disposition: inline; filename="nest-ledger.ics"');
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    echo $ics;
    exit;
} catch (Throwable $e) {
    /* 异常类名以外的信息（含异常消息、请求 token）一律不入日志 */
    error_log('[nest] calendar-ics error: ' . get_class($e));
    if (!headers_sent()) {
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        http_response_code(500);
        header_remove('Content-Type');
        header_remove('Content-Disposition');
        header('Cache-Control: no-store, max-age=0');
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: no-referrer');
    }
    exit;
}
