<?php
/**
 * Nest台账 · 热更新与公告接口（薄 HTTP 入口，全部需要登录）
 * GET  ?action=status             读取本地有效缓存状态（不发起任何外网请求）
 * GET  ?action=announcement       读取当前可见公告（被动调用，永远 200；缓存缺失或超 TTL 时尝试刷新）
 * POST {action:'status'}          同 GET status
 * POST {action:'announcement'}    同 GET announcement
 * POST {action:'check'}           手动检查更新（需 CSRF；30 秒冷却；拉取清单 + 验签 + 写缓存）
 * POST {action:'dismiss', id}     关闭公告（需 CSRF；写 app_state 关闭映射，并记已读公告）
 * POST {action:'popup_dismiss'}   手动记录已升版本 / 已读公告（需 CSRF；写 app_state 键 upd.popup.dismiss；弹窗「稍后再说」不调用）
 * POST {action:'prepare'}         下载并准备更新（仅登录 + CSRF；校验签名与哈希后暂存并备份，不改站点业务文件）
 * POST {action:'apply'}           执行覆盖（需新鲜会话；原子覆盖并健康核对，失败自动回滚）
 * POST {action:'rollback'}        回滚到备份（需新鲜会话；幂等，可重复重试）
 * Docker 部署下 prepare / apply / rollback 一律 403 docker_update_disabled。
 * 写站点动作均在互斥锁内完成，释放锁后才输出 JSON；出站请求全部经 nest_http_get（api/update-core.php），本文件不直连网络。
 */

declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/update-core.php';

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

$siteRoot = dirname(__DIR__);
$cfg = nest_config();
$allowHttp = !empty($cfg['allow_private_fetch']);

/**
 * 组装 status / check / prepare 通用响应体。
 * $manifest 为已验签清单（或 null），$checkedAt 为缓存 / 本次时间戳（或 null）。
 * 追加 canRollback / preparedVersion 两个安全字段（来自 state.json，不原样回传状态文件）。
 */
function nest_update_http_payload(PDO $pdo, string $siteRoot, array $cfg, $manifest, $checkedAt, bool $cached, bool $cooldown): array
{
    $currentVersion = nest_upd_current_version($siteRoot);
    $src = nest_upd_source_urls($cfg);
    $sourceConfigured = !empty($src['ok']) && !empty($src['urls']);
    $latestVersion = null;
    $packageSize = null;
    $packageUrl = null;
    $updateAvailable = false;
    $announcement = null;
    if (is_array($manifest)) {
        if (isset($manifest['version']) && is_string($manifest['version']) && $manifest['version'] !== '') {
            $latestVersion = $manifest['version'];
            $updateAvailable = nest_upd_is_newer_version($latestVersion, $currentVersion);
        }
        if (isset($manifest['size']) && is_int($manifest['size'])) {
            $packageSize = $manifest['size'];
        }
        if (isset($manifest['package_url']) && is_string($manifest['package_url'])) {
            $packageUrl = $manifest['package_url'];
        }
        $dismissed = nest_upd_dismissed_map($pdo);
        $announcement = nest_upd_visible_announcement($manifest, $dismissed);
    }
    $canRollback = false;
    $preparedVersion = null;
    if (!nest_upd_is_docker()) {
        $st = nest_upd_read_state($siteRoot);
        if (is_array($st)) {
            $stStatus = isset($st['status']) && is_string($st['status']) ? $st['status'] : '';
            if ($stStatus === 'applied' && is_dir($siteRoot . '/data/update/backup-' . (string)$st['id'])) {
                $canRollback = true;
            }
            if ($stStatus === 'prepared' && isset($st['to_version']) && is_string($st['to_version']) && $st['to_version'] !== '') {
                $preparedVersion = $st['to_version'];
            }
        }
    }
    return [
        'ok' => true,
        'mode' => nest_upd_is_docker() ? 'docker' : 'bt',
        'currentVersion' => $currentVersion,
        'sodiumAvailable' => function_exists('sodium_crypto_sign_verify_detached'),
        'sourceConfigured' => $sourceConfigured,
        'checkedAt' => is_int($checkedAt) ? $checkedAt : null,
        'latestVersion' => $latestVersion,
        'updateAvailable' => $updateAvailable,
        'packageSize' => $packageSize,
        'packageUrl' => $packageUrl,
        'announcement' => $announcement,
        'cached' => $cached,
        'cooldown' => $cooldown,
        'canRollback' => $canRollback,
        'preparedVersion' => $preparedVersion,
        'popupDismissed' => nest_upd_popup_dismiss_get($pdo),
    ];
}

/** 错误码白名单映射：code => [HTTP 状态码, 固定中文文案]；表外 code 一律归为 update_error */
function nest_update_error_map(): array
{
    return [
        'docker_update_disabled' => [403, 'Docker 部署不支持容器内覆盖，请按提示更新镜像'],
        'update_source_invalid' => [400, '配置的更新源地址无效'],
        'update_source_unconfigured' => [400, '尚未配置更新源地址'],
        'sodium_missing' => [503, '服务器未启用 sodium 扩展，无法验证更新签名'],
        'bad_manifest' => [422, '更新清单格式无效，已拒绝本次结果'],
        'bad_signature' => [422, '更新清单签名验证失败，已拒绝本次结果'],
        'update_fetch_failed' => [502, '无法连接更新源或下载超时，请稍后重试'],
        'downgrade_rejected' => [400, '仅支持升级到更高版本'],
        'package_fetch_failed' => [502, '无法下载更新包或下载超时'],
        'bad_hash' => [422, '安装包哈希或大小校验失败，已拒绝'],
        'zip_unsupported' => [422, '安装包结构或包含不允许的文件，已拒绝'],
        'preflight_failed' => [409, '站点目录或目标文件不满足覆盖条件，未做任何修改'],
        'perm_denied' => [500, '站点目录写入权限不足，更新未完成'],
        'no_prepared_update' => [409, '没有可用的更新准备或回滚记录'],
        'state_mismatch' => [409, '站点文件状态已变化，请重新下载准备更新'],
        'health_failed' => [500, '更新后检查未通过，已自动回滚到原版本'],
        'backup_corrupt' => [500, '备份文件校验失败或已缺失，未执行回滚'],
        'rollback_failed' => [500, '回滚未完成，备份已保留，请稍后重试或手动处理'],
        'lock_busy' => [409, '另一更新任务正在进行，请稍后重试'],
        'update_error' => [500, '更新服务暂时不可用，请稍后重试'],
    ];
}

try {
    if ($method === 'GET') {
        $action = isset($_GET['action']) && is_string($_GET['action']) ? trim($_GET['action']) : '';
        if ($action === '') {
            $action = 'status';
        }
        $in = [];
    } else {
        $in = nest_body();
        $action = isset($in['action']) && is_string($in['action']) ? $in['action'] : '';
    }

    /* 前置方法矩阵：所有写动作只接受 POST（GET 一律 405；POST 已在入口校验 CSRF） */
    $writeOnlyActions = ['check', 'dismiss', 'popup_dismiss', 'prepare', 'apply', 'rollback'];
    if (in_array($action, $writeOnlyActions, true) && $method !== 'POST') {
        nest_fail('写操作请使用 POST', 405);
    }

    /* ---------- status：只读本地有效缓存，绝不发外网请求 ---------- */
    if ($action === 'status') {
        $cache = nest_upd_read_cache($siteRoot);
        $manifest = is_array($cache) ? $cache['manifest'] : null;
        $checkedAt = is_array($cache) ? (int)$cache['fetched_at'] : null;
        nest_json(nest_update_http_payload($pdo, $siteRoot, $cfg, $manifest, $checkedAt, $cache !== null, false));
    }

    /* ---------- announcement：横幅被动调用，永远温和 200 ---------- */
    if ($action === 'announcement') {
        $cache = nest_upd_read_cache($siteRoot);
        $src = nest_upd_source_urls($cfg);
        $needFetch = ($cache === null) || ((time() - (int)$cache['fetched_at']) >= NEST_UPD_CACHE_TTL);
        if ($needFetch && !empty($src['ok']) && !empty($src['urls']) && function_exists('sodium_crypto_sign_verify_detached')) {
            $f = nest_upd_fetch_manifest($src['urls'], $allowHttp);
            if (!empty($f['ok']) && isset($f['manifest']) && is_array($f['manifest'])) {
                nest_upd_write_cache($siteRoot, $f['manifest']);
                $cache = ['fetched_at' => time(), 'manifest' => $f['manifest']];
            }
        }
        $announcement = null;
        if (is_array($cache)) {
            $dismissed = nest_upd_dismissed_map($pdo);
            $announcement = nest_upd_visible_announcement($cache['manifest'], $dismissed);
        }
        nest_json(['ok' => true, 'announcement' => $announcement]);
    }

    /* ---------- check：手动检查更新（仅 POST + CSRF + 30 秒冷却） ---------- */
    if ($action === 'check') {
        $src = nest_upd_source_urls($cfg);
        if (empty($src['ok'])) {
            nest_fail('配置的更新源地址无效', 400, ['code' => 'update_source_invalid']);
        }
        if (empty($src['urls'])) {
            nest_fail('尚未配置更新源地址', 400, ['code' => 'update_source_unconfigured']);
        }
        if (!function_exists('sodium_crypto_sign_verify_detached')) {
            nest_fail('服务器未启用 sodium 扩展，无法验证更新签名', 503, ['code' => 'sodium_missing']);
        }
        $cache = nest_upd_read_cache($siteRoot);
        if (is_array($cache) && (time() - (int)$cache['fetched_at']) < NEST_UPD_CHECK_COOLDOWN) {
            nest_json(nest_update_http_payload($pdo, $siteRoot, $cfg, $cache['manifest'], (int)$cache['fetched_at'], true, true));
        }
        $f = nest_upd_fetch_manifest($src['urls'], $allowHttp);
        if (empty($f['ok'])) {
            $code = isset($f['code']) && is_string($f['code']) ? $f['code'] : 'update_fetch_failed';
            if ($code !== 'bad_manifest' && $code !== 'bad_signature' && $code !== 'sodium_missing') {
                $code = 'update_fetch_failed';
            }
            nest_audit('update_check', 'fail:' . $code);
            if ($code === 'bad_manifest') {
                nest_fail('更新清单格式无效，已拒绝本次结果', 422, ['code' => 'bad_manifest']);
            }
            if ($code === 'bad_signature') {
                nest_fail('更新清单签名验证失败，已拒绝本次结果', 422, ['code' => 'bad_signature']);
            }
            if ($code === 'sodium_missing') {
                nest_fail('服务器未启用 sodium 扩展，无法验证更新签名', 503, ['code' => 'sodium_missing']);
            }
            nest_fail('无法连接更新源或下载超时，请稍后重试', 502, ['code' => 'update_fetch_failed']);
        }
        $manifest = $f['manifest'];
        $written = nest_upd_write_cache($siteRoot, $manifest);
        $checkedAt = time();
        if ($written) {
            $cacheAfter = nest_upd_read_cache($siteRoot);
            if (is_array($cacheAfter)) {
                $checkedAt = (int)$cacheAfter['fetched_at'];
            }
        }
        nest_audit('update_check', 'ok:' . (isset($manifest['version']) ? (string)$manifest['version'] : ''));
        nest_json(nest_update_http_payload($pdo, $siteRoot, $cfg, $manifest, $checkedAt, false, false));
    }

    /* ---------- dismiss：关闭公告（仅 POST + CSRF） ---------- */
    if ($action === 'dismiss') {
        $id = isset($in['id']) && is_string($in['id']) ? $in['id'] : '';
        if ($id === '' || preg_match('/^[A-Za-z0-9._-]{1,64}$/', $id) !== 1) {
            nest_fail('公告编号无效', 400, ['code' => 'bad_announcement_id']);
        }
        $cache = nest_upd_read_cache($siteRoot);
        $matchedId = '';
        if (is_array($cache) && isset($cache['manifest']['announcement']) && is_array($cache['manifest']['announcement'])
            && isset($cache['manifest']['announcement']['id']) && is_string($cache['manifest']['announcement']['id'])) {
            $matchedId = $cache['manifest']['announcement']['id'];
        }
        if ($matchedId !== $id && $cache === null) {
            $src = nest_upd_source_urls($cfg);
            if (!empty($src['ok']) && !empty($src['urls']) && function_exists('sodium_crypto_sign_verify_detached')) {
                $f = nest_upd_fetch_manifest($src['urls'], $allowHttp);
                if (!empty($f['ok']) && isset($f['manifest']) && is_array($f['manifest'])) {
                    nest_upd_write_cache($siteRoot, $f['manifest']);
                    $cache = ['fetched_at' => time(), 'manifest' => $f['manifest']];
                    if (isset($f['manifest']['announcement']) && is_array($f['manifest']['announcement'])
                        && isset($f['manifest']['announcement']['id']) && is_string($f['manifest']['announcement']['id'])) {
                        $matchedId = $f['manifest']['announcement']['id'];
                    }
                }
            }
        }
        if ($matchedId !== $id) {
            nest_fail('该公告不存在或已更新', 400, ['code' => 'announcement_not_found']);
        }
        if (!nest_upd_dismiss_id($pdo, $id)) {
            nest_fail('更新服务暂时不可用，请稍后重试', 500, ['code' => 'update_error']);
        }
        /* 关闭公告即已读：同步写入弹窗关闭记忆的「已读公告」（保留已升版本） */
        nest_upd_popup_record($pdo, '', $id);
        nest_audit('announcement_dismiss', $id);
        nest_json(['ok' => true, 'id' => $id]);
    }

    /* ---------- popup_dismiss：手动记录已升版本 / 已读公告（仅 POST + CSRF；弹窗稍后再说不再调用） ---------- */
    if ($action === 'popup_dismiss') {
        $version = isset($in['version']) && is_string($in['version']) ? $in['version'] : '';
        $annId = isset($in['annId']) && is_string($in['annId']) ? $in['annId'] : '';
        if ($version !== '' && (strlen($version) > 16 || preg_match('/^V\d+\.\d+$/', $version) !== 1)) {
            nest_fail('弹窗关闭参数无效', 400, ['code' => 'bad_popup_state']);
        }
        if ($annId !== '' && preg_match('/^[A-Za-z0-9._-]{1,64}$/', $annId) !== 1) {
            nest_fail('弹窗关闭参数无效', 400, ['code' => 'bad_popup_state']);
        }
        if (!nest_upd_popup_dismiss_set($pdo, $version, $annId)) {
            nest_fail('更新服务暂时不可用，请稍后重试', 500, ['code' => 'update_error']);
        }
        nest_audit('update_popup_dismiss', ($version === '' ? '-' : $version) . ':' . ($annId === '' ? '-' : $annId));
        nest_json([
            'ok' => true,
            'version' => ($version === '' ? null : $version),
            'annId' => ($annId === '' ? null : $annId),
        ]);
    }

    /* ---------- prepare / apply / rollback：宝塔热更新写站点动作 ---------- */
    if ($action === 'prepare' || $action === 'apply' || $action === 'rollback') {
        /* 门禁 1：Docker 硬拒（置于新鲜会话校验之前，保证恒定返回 docker_update_disabled） */
        if (nest_upd_is_docker()) {
            nest_audit('update_' . $action, 'fail:docker_update_disabled');
            nest_fail('Docker 部署不支持容器内覆盖，请按提示更新镜像', 403, ['code' => 'docker_update_disabled']);
        }
        /* 门禁 2：apply / rollback 要求新鲜会话；prepare 只需登录 + CSRF */
        if ($action === 'apply' || $action === 'rollback') {
            nest_require_fresh_auth();
        }
        /* 拿互斥锁：失败直接返回 lock_busy */
        $lockFp = nest_upd_acquire_lock($siteRoot);
        if (!$lockFp) {
            nest_audit('update_' . $action, 'fail:lock_busy');
            nest_fail('另一更新任务正在进行，请稍后重试', 409, ['code' => 'lock_busy']);
        }
        $out = ['ok' => false, 'error' => '更新服务暂时不可用，请稍后重试', 'code' => 'update_error'];
        $outStatus = 500;
        $auditEvent = null;
        $auditDetail = '';
        $auditExtraEvent = null;
        $auditExtraDetail = '';
        $errMap = nest_update_error_map();
        try {
            if ($action === 'prepare') {
                $r = nest_upd_prepare($siteRoot, $cfg, $pdo);
            } elseif ($action === 'apply') {
                $r = nest_upd_apply($siteRoot, $cfg, $pdo);
            } else {
                $r = nest_upd_rollback($siteRoot, $pdo);
            }
            if (!is_array($r)) {
                $r = ['ok' => false, 'code' => 'update_error'];
            }
            if (!empty($r['ok'])) {
                if ($action === 'prepare') {
                    $out = array_merge(
                        nest_update_http_payload($pdo, $siteRoot, $cfg, null, time(), false, false),
                        [
                            'toVersion' => isset($r['toVersion']) && is_string($r['toVersion']) ? $r['toVersion'] : null,
                            'fromVersion' => isset($r['fromVersion']) && is_string($r['fromVersion']) ? $r['fromVersion'] : null,
                            'filesCount' => isset($r['filesCount']) ? (int)$r['filesCount'] : 0,
                            'deleteCount' => isset($r['deleteCount']) ? (int)$r['deleteCount'] : 0,
                            'preparedVersion' => isset($r['toVersion']) && is_string($r['toVersion']) ? $r['toVersion'] : null,
                        ]
                    );
                    $out['ok'] = true;
                    $outStatus = 200;
                    $auditEvent = 'update_prepare';
                    $auditDetail = 'ok:' . (isset($r['toVersion']) && is_string($r['toVersion']) ? $r['toVersion'] : '');
                } elseif ($action === 'apply') {
                    /* 升级成功：服务端记录「已升版本」（保留已读公告），后续不再对该版本弹窗 */
                    $appliedVer = isset($r['toVersion']) && is_string($r['toVersion']) ? $r['toVersion'] : '';
                    if ($appliedVer !== '') {
                        nest_upd_popup_record($pdo, $appliedVer, '');
                    }
                    $out = [
                        'ok' => true,
                        'mode' => 'bt',
                        'fromVersion' => isset($r['fromVersion']) && is_string($r['fromVersion']) ? $r['fromVersion'] : null,
                        'toVersion' => isset($r['toVersion']) && is_string($r['toVersion']) ? $r['toVersion'] : null,
                        'appliedCount' => isset($r['appliedCount']) ? (int)$r['appliedCount'] : 0,
                        'currentVersion' => nest_upd_current_version($siteRoot),
                        'canRollback' => true,
                        'preparedVersion' => null,
                    ];
                    $outStatus = 200;
                    $auditEvent = 'update_apply';
                    $auditDetail = 'ok:' . (isset($r['fromVersion']) && is_string($r['fromVersion']) ? $r['fromVersion'] : '')
                        . '->' . (isset($r['toVersion']) && is_string($r['toVersion']) ? $r['toVersion'] : '');
                } else {
                    $restored = isset($r['restoredVersion']) && is_string($r['restoredVersion']) ? $r['restoredVersion'] : '';
                    $out = [
                        'ok' => true,
                        'mode' => 'bt',
                        'restoredVersion' => $restored,
                        'currentVersion' => $restored,
                        'wasAlreadyRolledBack' => !empty($r['wasAlreadyRolledBack']),
                        'canRollback' => false,
                        'preparedVersion' => null,
                    ];
                    $outStatus = 200;
                    $auditEvent = 'update_rollback';
                    $auditDetail = 'ok:' . (preg_match('/^V\d+\.\d+$/', $restored) === 1 ? $restored : '');
                }
            } else {
                $code = isset($r['code']) && is_string($r['code']) ? $r['code'] : 'update_error';
                if (!isset($errMap[$code])) {
                    $code = 'update_error';
                }
                $out = ['ok' => false, 'error' => $errMap[$code][1], 'code' => $code];
                if (isset($r['rolledBack'])) {
                    $out['rolledBack'] = (bool)$r['rolledBack'];
                }
                if (isset($r['fromVersion']) && is_string($r['fromVersion'])) {
                    $out['fromVersion'] = $r['fromVersion'];
                }
                $outStatus = $errMap[$code][0];
                if ($action === 'prepare') {
                    $auditEvent = 'update_prepare';
                    $auditDetail = 'fail:' . $code;
                } elseif ($action === 'apply') {
                    $auditEvent = 'update_apply';
                    $auditDetail = 'fail:' . $code;
                    if ($code === 'health_failed' && !empty($r['rolledBack'])) {
                        $auditExtraEvent = 'update_auto_rollback';
                        $auditExtraDetail = 'rolledBack:' . $code;
                    } elseif ($code === 'rollback_failed') {
                        $auditExtraEvent = 'update_auto_rollback';
                        $auditExtraDetail = 'fail:rollback_failed';
                    }
                } else {
                    $auditEvent = 'update_rollback';
                    $auditDetail = 'fail:' . $code;
                }
            }
        } catch (Throwable $e) {
            error_log('[nest] update core error: ' . get_class($e));
            $out = ['ok' => false, 'error' => '更新服务暂时不可用，请稍后重试', 'code' => 'update_error'];
            $outStatus = 500;
            $auditEvent = 'update_' . $action;
            $auditDetail = 'fail:update_error';
        } finally {
            nest_upd_release_lock($lockFp);
        }
        /* 锁已释放，写入审计后再输出 JSON（绝不在持锁 try 内输出或终止脚本） */
        if ($auditEvent !== null) {
            nest_audit($auditEvent, $auditDetail);
        }
        if ($auditExtraEvent !== null) {
            nest_audit($auditExtraEvent, $auditExtraDetail);
        }
        nest_json($out, $outStatus);
    }

    /* 其它任何未知 action */
    nest_fail('未知的操作', 400, ['code' => 'unknown_action']);
} catch (Throwable $e) {
    error_log('[nest] update error: ' . get_class($e));
    nest_fail('更新服务暂时不可用，请稍后重试', 500, ['code' => 'update_error']);
}
