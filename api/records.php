<?php
/**
 * Nest台账 · 记录接口（全部需要登录）
 * GET                       记录列表（密钥脱敏）+ 偏好设置
 * POST {action:'create'}    新增
 * POST {action:'update'}    更新（apiKey 省略=保持不变；clearKey=true=清空）
 * POST {action:'delete'}    删除
 * POST {action:'pin'}       置顶 / 取消置顶
 * POST {action:'quota'}     手动更新中转站（含免费）当前剩余额度（可选重置基准 / 加额度）
 * POST {action:'usage'}     手动更新官方订阅用量（窗口型 / 订阅额度型 / 余额制）
 * POST {action:'recharge'}  记一笔充值（全部记录类型：官方订阅 / 中转站 / 免费；余额制可同步加余额）
 * POST {action:'tags'}      更新记录标签（全部类型，最多 5 个）
 * POST {action:'view'}      保存卡片 / 表格视图偏好
 * POST {action:'theme'}     保存主题偏好（system / light / dark）
 * POST {action:'reveal'}    按需返回明文密钥（仅内存展示 / 复制用）
 * POST {action:'sample-keep'|'sample-clear'}  示例数据处理
 */

declare(strict_types=1);

require __DIR__ . '/bootstrap.php';

nest_start_session();
nest_require_auth();
$pdo = nest_db();
$method = nest_method();

if ($method === 'GET') {
    $rows = $pdo->query('SELECT * FROM records ORDER BY created_at DESC, id ASC')->fetchAll();
    $records = array_map('nest_row_to_record', $rows);
    $theme = nest_state_get($pdo, 'theme', 'system');
    if (!in_array($theme, ['system', 'light', 'dark'], true)) {
        $theme = 'system';
    }
    nest_json([
        'ok' => true,
        'records' => $records,
        'meta' => [
            'view' => nest_state_get($pdo, 'view', 'card') === 'table' ? 'table' : 'card',
            'theme' => $theme,
            'lastExportAt' => nest_state_get($pdo, 'lastExportAt', null),
            'count' => count($records),
        ],
    ]);
}

if ($method !== 'POST') {
    nest_fail('不支持的请求方法', 405);
}

nest_require_csrf();
$body = nest_body();
$action = (string)($body['action'] ?? '');

switch ($action) {
    case 'create': {
        if (!is_array($body['record'] ?? null)) {
            nest_fail('缺少记录数据', 400);
        }
        $in = $body['record'];
        $data = nest_validate_record($in, null);
        if (nest_fetch_record($pdo, $data['id'])) {
            nest_fail('记录 ID 已存在，请重试', 409);
        }
        $plain = nest_str($in['apiKey'] ?? '', 500);
        nest_insert_record($pdo, $data, nest_encrypt($plain), nest_mask($plain));
        $row = nest_fetch_record($pdo, $data['id']);
        nest_json(['ok' => true, 'record' => nest_row_to_record($row)]);
    }

    case 'update': {
        if (!is_array($body['record'] ?? null)) {
            nest_fail('缺少记录数据', 400);
        }
        $in = $body['record'];
        $id = nest_str($in['id'] ?? '', 80);
        $existing = $id === '' ? null : nest_fetch_record($pdo, $id);
        if (!$existing) {
            nest_fail('记录不存在或已被删除', 404);
        }
        $data = nest_validate_record($in, $existing);
        $data['id'] = $id;

        $enc = null;
        $mask = null;
        if (!empty($body['clearKey'])) {
            $enc = '';
            $mask = '';
        } elseif (array_key_exists('apiKey', $in) && is_string($in['apiKey']) && trim($in['apiKey']) !== '') {
            $plain = nest_str($in['apiKey'], 500);
            $enc = nest_encrypt($plain);
            $mask = nest_mask($plain);
        }
        nest_update_record($pdo, $data, $enc, $mask);
        /* 地址 / 密钥 / 类型变化后，旧的最接近一次接通测试结果失效（历史日志保留） */
        if ((string)$existing['category'] !== 'relay' || (string)$existing['endpoint'] !== (string)$data['endpoint'] || $enc !== null) {
            nest_clear_probe_result($pdo, $id);
        }
        $row = nest_fetch_record($pdo, $id);
        nest_json(['ok' => true, 'record' => nest_row_to_record($row)]);
    }

    case 'delete': {
        $id = nest_str($body['id'] ?? '', 80);
        if ($id === '') {
            nest_fail('缺少记录 ID', 400);
        }
        $pdo->prepare('DELETE FROM probe_logs WHERE record_id = ?')->execute([$id]);
        $stmt = $pdo->prepare('DELETE FROM records WHERE id = ?');
        $stmt->execute([$id]);
        nest_json(['ok' => true, 'deleted' => $stmt->rowCount()]);
    }

    case 'pin': {
        $id = nest_str($body['id'] ?? '', 80);
        $pinned = nest_bool($body['pinned'] ?? false) ? 1 : 0;
        $stmt = $pdo->prepare('UPDATE records SET pinned = ?, updated_at = ? WHERE id = ?');
        $stmt->execute([$pinned, nest_now(), $id]);
        $row = nest_fetch_record($pdo, $id);
        if (!$row) {
            nest_fail('记录不存在', 404);
        }
        nest_json(['ok' => true, 'record' => nest_row_to_record($row)]);
    }

    case 'quota': {
        $id = nest_str($body['id'] ?? '', 80);
        $row = $id === '' ? null : nest_fetch_record($pdo, $id);
        if (!$row) {
            nest_fail('记录不存在或已被删除', 404);
        }
        $rec = nest_row_to_record($row);
        if ($rec['category'] !== 'relay') {
            nest_fail('只有中转站记录支持更新额度', 400);
        }
        $mode = nest_str($body['mode'] ?? 'reduce', 16);
        if ($mode !== 'add' && $mode !== 'reduce') {
            nest_fail('无效的更新方式', 400);
        }
        $resetBase = nest_bool($body['resetBase'] ?? false);
        if ($mode === 'add') {
            /* 加额度（活动赠送 / 额外领取）：剩余与基准同时增加，已用额度保持不变 */
            $delta = nest_quota_number($body['amount'] ?? ($body['quotaBalance'] ?? null));
            if ($delta === null || $delta <= 0) {
                nest_fail('请填写大于 0 的新增额度', 400);
            }
            $oldBalance = $rec['quotaBalance'] === null ? 0.0 : (float)$rec['quotaBalance'];
            $oldBase = $rec['quotaBase'] === null ? $oldBalance : (float)$rec['quotaBase'];
            $balance = round($oldBalance + $delta, 4);
            $base = round($oldBase + $delta, 4);
            if ($balance > NEST_QUOTA_MAX || $base > NEST_QUOTA_MAX) {
                nest_fail('新增后额度超出上限', 400);
            }
            if ($resetBase) {
                $base = $balance;
            }
        } else {
            /* 减额度 / 常规更新：按最新当前剩余更新；默认保持基准，可勾选重置基准 */
            $balance = nest_quota_number($body['quotaBalance'] ?? null);
            if ($balance === null) {
                nest_fail('请填写有效的剩余额度', 400);
            }
            $base = $rec['quotaBase'];
            if ($resetBase || $base === null || $base <= 0) {
                $base = $balance;
            }
            $base = round((float)$base, 4);
        }
        $now = nest_now();
        $stmt = $pdo->prepare('UPDATE records SET quota_balance = ?, quota_base = ?, quota_updated_at = ?, updated_at = ? WHERE id = ?');
        $stmt->execute([$balance, $base, $now, $now, $id]);
        $fresh = nest_fetch_record($pdo, $id);
        nest_json(['ok' => true, 'record' => nest_row_to_record($fresh)]);
    }

    case 'recharge': {
        $id = nest_str($body['id'] ?? '', 80);
        $row = $id === '' ? null : nest_fetch_record($pdo, $id);
        if (!$row) {
            nest_fail('记录不存在或已被删除', 404);
        }
        $rawAmount = $body['amount'] ?? null;
        if ($rawAmount === null || $rawAmount === '' || !is_numeric($rawAmount)) {
            nest_fail('请填写大于 0 的充值金额', 400);
        }
        $amount = nest_money($rawAmount);
        if ($amount === null || $amount <= 0) {
            nest_fail('请填写大于 0 的充值金额（最多两位小数）', 400);
        }
        $dateRaw = trim((string)($body['date'] ?? ''));
        $date = null;
        if ($dateRaw !== '') {
            if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateRaw) || nest_date($dateRaw) === null) {
                nest_fail('充值日期格式应为 YYYY-MM-DD', 400);
            }
            $date = $dateRaw;
        }
        $note = nest_str($body['note'] ?? '', 60);
        $rec = nest_row_to_record($row);
        $list = is_array($rec['recharges'] ?? null) ? $rec['recharges'] : [];
        if (count($list) >= NEST_MAX_RECHARGES) {
            nest_fail('单条记录最多保存 ' . NEST_MAX_RECHARGES . ' 笔充值记录', 400);
        }
        $item = ['id' => 'rc' . bin2hex(random_bytes(4)), 'date' => $date, 'amount' => $amount, 'note' => $note];
        $list[] = $item;
        $now = nest_now();
        $syncBalance = nest_bool($body['syncBalance'] ?? false);
        $isBalanceSub = $rec['category'] === 'subscription' && nest_sub_usage_key($rec['usageType']) === 'balance';
        if ($syncBalance && $isBalanceSub) {
            $oldBalance = $rec['usageBalance'] === null ? 0.0 : (float)$rec['usageBalance'];
            $newBalance = round($oldBalance + $amount, 4);
            if ($newBalance > NEST_QUOTA_MAX) {
                nest_fail('充值后余额超出上限', 400);
            }
            $stmt = $pdo->prepare('UPDATE records SET recharges = ?, usage_balance = ?, usage_updated_at = ?, updated_at = ? WHERE id = ?');
            $stmt->execute([json_encode($list, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $newBalance, $now, $now, $id]);
        } else {
            $stmt = $pdo->prepare('UPDATE records SET recharges = ?, updated_at = ? WHERE id = ?');
            $stmt->execute([json_encode($list, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $now, $id]);
        }
        $fresh = nest_fetch_record($pdo, $id);
        nest_json(['ok' => true, 'record' => nest_row_to_record($fresh), 'recharge' => $item]);
    }

    case 'usage': {
        $id = nest_str($body['id'] ?? '', 80);
        $row = $id === '' ? null : nest_fetch_record($pdo, $id);
        if (!$row) {
            nest_fail('记录不存在或已被删除', 404);
        }
        $rec = nest_row_to_record($row);
        if ($rec['category'] !== 'subscription') {
            nest_fail('只有官方订阅支持更新用量', 400);
        }
        $kind = nest_sub_usage_key($rec['usageType']);
        if ($kind === '') {
            nest_fail('请先在编辑记录里选择用量类型（窗口型 / 订阅额度型 / 余额制）', 400);
        }
        $now = nest_now();
        if ($kind === 'window') {
            $win5 = nest_usage_pct($body['win5Pct'] ?? null);
            $week = nest_usage_pct($body['weekPct'] ?? null);
            if ($win5 === null && $week === null) {
                nest_fail('两个窗口至少填写一个已用百分比', 400);
            }
            $stmt = $pdo->prepare('UPDATE records SET usage_win5_pct = ?, usage_week_pct = ?, usage_updated_at = ?, updated_at = ? WHERE id = ?');
            $stmt->execute([$win5, $week, $now, $now, $id]);
        } elseif ($kind === 'quota') {
            $unit = nest_usage_unit_key($body['unit'] ?? '');
            if (!in_array($unit, NEST_USAGE_UNITS, true)) {
                nest_fail('请选择有效的计量单位', 400);
            }
            $unitLabel = $unit === 'custom' ? nest_str($body['unitLabel'] ?? '', 12) : '';
            if ($unit === 'custom' && $unitLabel === '') {
                nest_fail('自定义单位需要填写单位名（例如 AFP，最多 12 个字）', 400);
            }
            $used = nest_usage_number($body['used'] ?? null);
            $total = nest_usage_number($body['total'] ?? null);
            if ($used === null) {
                nest_fail('请填写有效的已用数量（不小于 0 的数字）', 400);
            }
            if ($total === null || $total <= 0) {
                nest_fail('请填写有效的总量（大于 0 的数字）', 400);
            }
            $resetCycle = nest_usage_reset_cycle($body['resetCycle'] ?? '');
            if (!in_array($resetCycle, NEST_USAGE_RESET_CYCLES, true)) {
                nest_fail('请选择有效的重置周期', 400);
            }
            $addon = nest_usage_number($body['addonBalance'] ?? null);
            $stmt = $pdo->prepare('UPDATE records SET usage_unit = ?, usage_unit_label = ?, usage_total = ?, usage_used = ?, usage_reset_cycle = ?, addon_balance = ?, usage_updated_at = ?, updated_at = ? WHERE id = ?');
            $stmt->execute([$unit, $unitLabel, $total, $used, $resetCycle, $addon, $now, $now, $id]);
        } else {
            $balance = nest_usage_number($body['balance'] ?? null);
            if ($balance === null) {
                nest_fail('请填写当前余额（不小于 0 的数字）', 400);
            }
            $stmt = $pdo->prepare('UPDATE records SET usage_balance = ?, usage_updated_at = ?, updated_at = ? WHERE id = ?');
            $stmt->execute([$balance, $now, $now, $id]);
        }
        $fresh = nest_fetch_record($pdo, $id);
        nest_json(['ok' => true, 'record' => nest_row_to_record($fresh)]);
    }

    case 'tags': {
        $id = nest_str($body['id'] ?? '', 80);
        $row = $id === '' ? null : nest_fetch_record($pdo, $id);
        if (!$row) {
            nest_fail('记录不存在或已被删除', 404);
        }
        $tags = nest_tags($body['tags'] ?? []);
        $now = nest_now();
        $stmt = $pdo->prepare('UPDATE records SET tags = ?, updated_at = ? WHERE id = ?');
        $stmt->execute([json_encode($tags, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $now, $id]);
        $fresh = nest_fetch_record($pdo, $id);
        nest_json(['ok' => true, 'record' => nest_row_to_record($fresh)]);
    }

    case 'view': {
        $view = nest_str($body['view'] ?? '', 16) === 'table' ? 'table' : 'card';
        nest_state_set($pdo, 'view', $view);
        nest_json(['ok' => true, 'view' => $view]);
    }

    case 'theme': {
        $theme = nest_str($body['theme'] ?? '', 16);
        if (!in_array($theme, ['system', 'light', 'dark'], true)) {
            nest_fail('无效的主题设置', 400);
        }
        nest_state_set($pdo, 'theme', $theme);
        nest_json(['ok' => true, 'theme' => $theme]);
    }

    case 'reveal': {
        nest_require_fresh_auth();
        $id = nest_str($body['id'] ?? '', 80);
        $row = $id === '' ? null : nest_fetch_record($pdo, $id);
        if (!$row) {
            nest_fail('记录不存在', 404);
        }
        $plain = nest_decrypt((string)$row['api_key_enc']);
        if ($plain === '') {
            nest_fail('该记录没有保存密钥，或密钥无法解密（app_secret 是否变更？）', 404);
        }
        nest_audit('key_reveal', $id);
        nest_json(['ok' => true, 'apiKey' => $plain]);
    }

    case 'sample-keep': {
        $pdo->exec('UPDATE records SET sample = 0 WHERE sample = 1');
        nest_json(['ok' => true]);
    }

    case 'sample-clear': {
        $pdo->exec('DELETE FROM probe_logs WHERE record_id IN (SELECT id FROM records WHERE sample = 1)');
        $pdo->exec('DELETE FROM records WHERE sample = 1');
        nest_json(['ok' => true]);
    }

    default:
        nest_fail('未知的操作', 400);
}
