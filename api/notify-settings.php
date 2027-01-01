<?php
/**
 * Nest台账 · 通知设置接口（薄 HTTP 入口，全部需要登录）
 * GET  ?action=get                  读取通知设置（含脱敏回执与订阅 / 触发链接）
 * POST {action:'get'}               同上
 * POST {action:'save'}              保存提醒规则 / 渠道开关 / SendKey / SMTP（需 CSRF）
 * POST {action:'rotate', which}     重置 ics / trigger token（需 CSRF）
 * POST {action:'test', channel}     测试发送（需 CSRF；5 秒 DB 冷却；用已保存配置且不要求渠道开关开启）
 * GET/POST {action:'logs'}          最近发送日志（最多 20 条）
 *
 * 密钥只以密文存 app_state.notify.secrets，响应只返回脱敏串。
 */

declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/notify-core.php';

nest_start_session();
nest_require_auth();
$pdo = nest_db();
$method = nest_method();

if ($method !== 'GET' && $method !== 'POST') {
    nest_fail('不支持的请求方法', 405);
}
if ($method === 'POST') {
    nest_require_csrf();
}

try {
    if ($method === 'GET') {
        $action = isset($_GET['action']) && is_string($_GET['action']) ? trim($_GET['action']) : '';
        if ($action === '') {
            $action = 'get';
        }
        $in = [];
    } else {
        $in = nest_body();
        $action = isset($in['action']) && is_string($in['action']) ? $in['action'] : '';
    }

    if ($action === 'get') {
        nest_json(nest_notify_settings_payload($pdo));
    }

    if ($action === 'logs') {
        nest_json(['ok' => true, 'logs' => nest_notify_recent_logs($pdo, 20)]);
    }

    if ($action === 'save') {
        if ($method !== 'POST') {
            nest_fail('写操作请使用 POST', 405);
        }
        try {
            nest_notify_save($pdo, $in);
        } catch (InvalidArgumentException $e) {
            nest_fail($e->getMessage(), 400);
        }
        nest_json(nest_notify_settings_payload($pdo));
    }

    if ($action === 'rotate') {
        if ($method !== 'POST') {
            nest_fail('写操作请使用 POST', 405);
        }
        $which = isset($in['which']) && is_string($in['which']) ? $in['which'] : '';
        if ($which !== 'ics' && $which !== 'trigger') {
            nest_fail('未知的 token 类型', 400);
        }
        $newToken = nest_notify_token_rotate($pdo, $which);
        nest_audit('notify_token_reset', $which);
        $path = $which === 'ics' ? 'calendar.ics?token=' . $newToken : 'api/notify.php?token=' . $newToken;
        nest_json([
            'ok' => true,
            'which' => $which,
            'path' => $path,
            'url' => nest_notify_abs_url($path),
        ]);
    }

    if ($action === 'test') {
        if ($method !== 'POST') {
            nest_fail('写操作请使用 POST', 405);
        }
        $channel = (isset($in['channel']) && is_string($in['channel'])) ? $in['channel'] : '';
        if ($channel !== 'scmax' && $channel !== 'mail') {
            nest_fail('未知的测试渠道', 400);
        }
        /* 5 秒 DB 冷却：冷却期内不发任何网络请求、不写日志 */
        $lastStmt = $pdo->prepare("SELECT created_at FROM notify_logs WHERE channel = ? AND kind = 'test' ORDER BY id DESC LIMIT 1");
        $lastStmt->execute([$channel]);
        $lastAt = $lastStmt->fetchColumn();
        if (is_string($lastAt) && $lastAt !== '') {
            $lastTs = strtotime($lastAt);
            if ($lastTs !== false && (time() - (int)$lastTs) < 5) {
                nest_fail('测试发送过于频繁，请 5 秒后再试', 429);
            }
        }
        /* 只用数据库已保存配置，不读请求 body 夹带的草稿密钥；不要求渠道开关开启 */
        $secrets = nest_notify_get_secrets($pdo);
        $settings = nest_notify_get_settings($pdo);
        $tzName = (isset($settings['tz']) && is_string($settings['tz']) && trim($settings['tz']) !== '') ? $settings['tz'] : 'UTC';
        try {
            $tzObj = new DateTimeZone($tzName);
        } catch (Throwable $e) {
            $tzObj = new DateTimeZone('UTC');
        }
        if ($channel === 'scmax') {
            if ($secrets['scmaxKey'] === '') {
                nest_fail('请先保存 Server酱 Max SendKey 再测试', 400);
            }
        } else {
            $smtp = nest_notify_smtp_get($pdo);
            $mailReady = $smtp['host'] !== ''
                && filter_var($smtp['to'], FILTER_VALIDATE_EMAIL) !== false
                && filter_var($smtp['from'], FILTER_VALIDATE_EMAIL) !== false
                && ($smtp['user'] === '' || $secrets['smtpPass'] !== '');
            if (!$mailReady) {
                nest_fail('请先完整填写收件邮箱与 SMTP 配置再测试', 400);
            }
        }
        $title = 'Nest台账：通知测试';
        $localTimeText = (new DateTimeImmutable('now', $tzObj))->format('Y-m-d H:i:s');
        $body = "这是一条 Nest台账 测试消息，无需处理。\n发送时间：" . $localTimeText . "\n若你收到此消息，说明该通知渠道配置正常。";
        if ($channel === 'scmax') {
            $res = nest_notify_send_scmax((string)$secrets['scmaxKey'], $title, $body);
        } else {
            $res = nest_notify_send_smtp($smtp, (string)$secrets['smtpPass'], $title, $body);
        }
        nest_notify_log_write($pdo, [
            'channel' => $channel,
            'record_id' => '',
            'record_name' => '通知测试',
            'level' => 'test',
            'due_date' => '',
            'kind' => 'test',
            'ok' => !empty($res['ok']) ? 1 : 0,
            'status_code' => ((int)$res['status'] > 0) ? (int)$res['status'] : null,
            'message' => (string)$res['message'],
        ], $secrets);
        if (!empty($res['ok'])) {
            nest_json(nest_notify_settings_payload($pdo));
        }
        nest_fail((string)$res['message'] !== '' ? (string)$res['message'] : '测试发送失败，请检查渠道配置', 502);
    }

    nest_fail('未知的通知设置操作', 400);
} catch (Throwable $e) {
    error_log('[nest] notify-settings error: ' . get_class($e));
    nest_fail('通知设置服务暂时不可用', 500);
}
