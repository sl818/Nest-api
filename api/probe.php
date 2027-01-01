<?php
/**
 * Nest台账 · 中转站接通测试
 * GET  ?range=7|30|all           历史接通性聚合（probe_logs 按记录汇总 + 最近 12 次明细）
 * POST {action:'run', id}        对单条中转站记录读取站方 /models 探活（OpenAI / Anthropic 双鉴权依次尝试），
 *                                保存最近一次结果并追加一条历史日志。
 *
 * 只使用记录中已保存的接入地址与 API 密钥（服务端解密），密钥不出服务器；
 * 只读 /models，不发送对话请求、不消耗对话额度；出站请求统一走 nest_http_get() 防 SSRF。
 */

declare(strict_types=1);

/* 接通测试历史保留：每次探活（POST）顺带清理超过 90 天的 probe_logs 行 */
const NEST_PROBE_RETENTION_DAYS = 90;

require __DIR__ . '/bootstrap.php';

nest_start_session();
nest_require_auth();
$pdo = nest_db();
$method = nest_method();

/* =========================================================
   GET：历史接通性聚合（近 7 天 / 近 30 天 / 全部）
   ========================================================= */
if ($method === 'GET') {
    $range = nest_str($_GET['range'] ?? '30', 8);
    if (!in_array($range, ['7', '30', 'all'], true)) {
        $range = '30';
    }
    $days = $range === '7' ? 7 : ($range === '30' ? 30 : 0);
    $cutoff = $days > 0 ? gmdate('Y-m-d\TH:i:s\Z', time() - $days * 86400) : '';

    $sql = "SELECT p.record_id, p.tested_at, p.ok, p.latency_ms
            FROM probe_logs p
            INNER JOIN records r ON r.id = p.record_id AND r.category = 'relay'";
    $params = [];
    if ($cutoff !== '') {
        $sql .= ' WHERE p.tested_at >= ?';
        $params[] = $cutoff;
    }
    $sql .= ' ORDER BY p.record_id ASC, p.tested_at ASC, p.id ASC';
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);

    $by = [];
    foreach ($stmt->fetchAll() as $log) {
        $rid = (string)$log['record_id'];
        if (!isset($by[$rid])) {
            $by[$rid] = ['id' => $rid, 'total' => 0, 'ok' => 0, 'latencySum' => 0, 'logs' => []];
        }
        $by[$rid]['total'] += 1;
        $ok = (int)$log['ok'] === 1;
        if ($ok) {
            $by[$rid]['ok'] += 1;
        }
        $by[$rid]['latencySum'] += (int)($log['latency_ms'] ?? 0);
        $by[$rid]['logs'][] = [
            'ok' => $ok,
            'latencyMs' => $log['latency_ms'] === null ? null : (int)$log['latency_ms'],
            'testedAt' => (string)$log['tested_at'],
        ];
    }

    $boards = [];
    foreach ($by as $b) {
        $boards[] = [
            'id' => $b['id'],
            'total' => $b['total'],
            'ok' => $b['ok'],
            'avgLatencyMs' => $b['total'] > 0 ? (int)round($b['latencySum'] / $b['total']) : null,
            'recent' => array_slice($b['logs'], -12),
        ];
    }

    nest_json([
        'ok' => true,
        'range' => $range,
        'boards' => $boards,
        'generatedAt' => nest_now(),
    ]);
}

if ($method !== 'POST') {
    nest_fail('不支持的请求方法', 405);
}

nest_require_csrf();
$body = nest_body();
if (($body['action'] ?? '') !== 'run') {
    nest_fail('未知的操作', 400);
}

$id = nest_str($body['id'] ?? '', 80);
if ($id === '') {
    nest_fail('缺少记录 ID', 400);
}
/* 历史日志保留策略：探活时清理过期 probe_logs（失败只记日志，不影响探活结果） */
try {
    $cutoffLog = gmdate('Y-m-d\TH:i:s\Z', time() - NEST_PROBE_RETENTION_DAYS * 86400);
    $pdo->prepare('DELETE FROM probe_logs WHERE tested_at < ?')->execute([$cutoffLog]);
} catch (Throwable $e) {
    error_log('[nest] probe log cleanup failed: ' . $e->getMessage());
}
$row = nest_fetch_record($pdo, $id);
if (!$row) {
    nest_fail('记录不存在或已被删除', 404);
}
if ((string)$row['category'] !== 'relay') {
    nest_fail('仅中转站支持接通测试', 400);
}
/* 已归档（已用完 / 已放弃 / 已过期）中转站不参与接通测试：拒绝于解密密钥与出站请求之前 */
if (in_array((string)$row['status'], ['used', 'abandoned', 'expired'], true)) {
    nest_fail('已归档的记录不参与接通测试，请先恢复为进行中的状态', 400);
}

$endpoint = (string)$row['endpoint'];
$apiKey = nest_decrypt((string)($row['api_key_enc'] ?? ''));
if ($endpoint === '') {
    nest_fail('该记录没有接入地址，请先在台账中补全', 400);
}
if ($apiKey === '') {
    nest_fail('该记录没有保存密钥，请先在编辑弹窗中填写密钥', 400);
}
$base = nest_models_base($endpoint);
if ($base === '') {
    nest_fail('接入地址无效', 400);
}

function nest_probe_failure_message(int $status): string
{
    if ($status === 401 || $status === 403) {
        return 'Key 无效或没有权限（HTTP ' . $status . '）';
    }
    if ($status === 404) {
        return '地址可能不对，或该站不开放模型列表接口（HTTP 404）';
    }
    if ($status === 429) {
        return '请求太频繁，请稍后再试（HTTP 429）';
    }
    if ($status >= 500) {
        return '站方服务器错误，请稍后再试（HTTP ' . $status . '）';
    }
    return '该站返回了异常状态（HTTP ' . $status . '）';
}

/* =========================================================
   POST：探活（记录存储 + 追加日志）
   ========================================================= */
$attempts = [
    ['protocol' => 'openai', 'headers' => ['Authorization: Bearer ' . $apiKey, 'Accept: application/json']],
    ['protocol' => 'anthropic', 'headers' => ['x-api-key: ' . $apiKey, 'anthropic-version: 2023-06-01', 'Accept: application/json']],
];

$started = microtime(true);
$result = [
    'status' => 'fail',
    'http' => 0,
    'latencyMs' => 0,
    'protocol' => '',
    'models' => null,
    'message' => '',
    'testedAt' => nest_now(),
];

foreach ($attempts as $index => $attempt) {
    try {
        $res = nest_http_get($base . '/models', $attempt['headers'], 10, 1048576);
    } catch (Throwable $e) {
        /* 网络错误不换头重试：换了也一样 */
        $result['latencyMs'] = (int)round((microtime(true) - $started) * 1000);
        $result['http'] = 0;
        $result['message'] = nest_str('无法连接该中转站：' . $e->getMessage() . '（请确认接入地址可访问）', 200);
        break;
    }
    $httpStatus = (int)$res['status'];
    $result['http'] = $httpStatus;
    if ($httpStatus === 200) {
        $json = json_decode((string)$res['body'], true);
        $models = nest_parse_models($json);
        $result['latencyMs'] = (int)round((microtime(true) - $started) * 1000);
        if ($models === null) {
            $result['status'] = 'fail';
            $result['http'] = 200;
            $result['message'] = '该地址返回的不是模型列表，请检查接入地址（HTTP 200）';
        } else {
            $result['status'] = 'ok';
            $result['protocol'] = $attempt['protocol'];
            $result['models'] = count($models);
            $result['message'] = '';
        }
        break;
    }
    /* 只有 401 / 403 / 404 才换 Anthropic 头再试一次 */
    if ($index === 0 && in_array($httpStatus, [401, 403, 404], true)) {
        continue;
    }
    $result['latencyMs'] = (int)round((microtime(true) - $started) * 1000);
    $result['message'] = nest_str(nest_probe_failure_message($httpStatus), 200);
    break;
}
if ($result['message'] === '' && $result['status'] === 'fail') {
    $result['message'] = 'Key 无效或该站不开放模型列表接口（OpenAI 与 Anthropic 鉴权均失败）';
}

$testedAt = $result['testedAt'];
$okFlag = $result['status'] === 'ok' ? 1 : 0;

try {
    $pdo->beginTransaction();
    $upd = $pdo->prepare('UPDATE records SET probe_status = ?, probe_http = ?, probe_latency_ms = ?, probe_protocol = ?, probe_models = ?, probe_message = ?, probe_tested_at = ? WHERE id = ?');
    $upd->execute([
        $result['status'],
        $result['http'] === null ? null : (int)$result['http'],
        (int)$result['latencyMs'],
        (string)$result['protocol'],
        $result['models'] === null ? null : (int)$result['models'],
        nest_str($result['message'], 200),
        $testedAt,
        $id,
    ]);
    $log = $pdo->prepare('INSERT INTO probe_logs (record_id, tested_at, ok, http_status, latency_ms, protocol, model_count, message) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    $log->execute([
        $id,
        $testedAt,
        $okFlag,
        $result['http'] === null ? null : (int)$result['http'],
        (int)$result['latencyMs'],
        (string)$result['protocol'],
        $result['models'] === null ? null : (int)$result['models'],
        nest_str($result['message'], 200),
    ]);
    $pdo->commit();
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    throw $e;
}

$fresh = nest_fetch_record($pdo, $id);
nest_json([
    'ok' => true,
    'record' => $fresh ? nest_row_to_record($fresh) : null,
    'result' => [
        'id' => $id,
        'status' => $result['status'],
        'http' => $result['http'],
        'latencyMs' => $result['latencyMs'],
        'protocol' => $result['protocol'],
        'models' => $result['models'],
        'message' => $result['message'],
        'testedAt' => $testedAt,
    ],
]);
