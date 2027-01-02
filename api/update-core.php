<?php
/**
 * Nest台账 · 热更新核心库（纯函数，不含任何 HTTP 入口逻辑）
 * 职责：
 *   - update.json 源地址解析与白名单校验
 *   - 规范化签名消息（与 tools/sign-update.mjs 逐字节一致）
 *   - 清单字段白名单校验 + Ed25519 验签（sodium）
 *   - 经 nest_http_get 拉取清单、多源回退
 *   - 本地缓存读写与读后重验签（防缓存投毒）
 *   - 版本比较、公告关闭状态（app_state 键 upd.ann.dismiss）与可见公告过滤
 *   - 宝塔热更新：ZIP 门卫与白名单暂存、原子覆盖、健康核对、自动与手动回滚（H2）
 * 约束：不读请求超全局、不调用 nest_fail / exit / die / header / echo，统一返回数组结果；
 *       所有落盘路径由形参 $siteRoot 显式传入，不依赖 getcwd() / __DIR__。
 */

/* 正式 Ed25519 公钥（hex，64 字符；公钥非秘密；对应私钥由维护者离线保管） */
const NEST_UPD_PUBLIC_KEY_HEX = 'f9e9f76d74df8001ec2f46cdb77fefe69906505e1fb7476fd0156bcfc577b6c2';
/* 内置更新源（jsDelivr 在前、GitHub raw 在后按序回退；运维可在 config.php 用非空数组 update_manifest_urls 覆盖，空数组回退内置源） */
const NEST_UPD_BUILTIN_MANIFEST_URLS = ['https://cdn.jsdelivr.net/gh/sl818/Nest-api-releases@main/update.json', 'https://raw.githubusercontent.com/sl818/Nest-api/main/update.json'];
const NEST_UPD_MANIFEST_MAX_BYTES = 524288;
const NEST_UPD_HTTP_TIMEOUT = 10;
const NEST_UPD_CACHE_TTL = 900;
const NEST_UPD_CHECK_COOLDOWN = 30;
/* app_state 键（长 15 字符，符合 VARCHAR(64)）：值为主 JSON 映射 { 公告id: 关闭时间戳 } */
const NEST_UPD_DISMISS_STATE_KEY = 'upd.ann.dismiss';
/* app_state 键（长 17 字符，符合 VARCHAR(64)）：登录后更新弹窗关闭记忆，值 JSON { version, annId, ts } */
const NEST_UPD_POPUP_DISMISS_KEY = 'upd.popup.dismiss';
const NEST_UPD_PACKAGE_MAX_BYTES = 16777216;
const NEST_UPD_ZIP_MAX_ENTRIES = 2000;
const NEST_UPD_ZIP_MAX_ENTRY_BYTES = 33554432;
const NEST_UPD_ZIP_MAX_TOTAL_BYTES = 134217728;
const NEST_UPD_BACKUP_KEEP = 2;
const NEST_UPD_STATE_REL = 'data/update/state.json';

/* =========================================================
   部署形态与版本
   ========================================================= */

/**
 * 是否 Docker 部署：优先环境变量 NEST_DEPLOY_MODE（docker / bt），
 * 否则按容器内标记文件判断。
 */
function nest_upd_is_docker()
{
    $mode = getenv('NEST_DEPLOY_MODE');
    if (is_string($mode)) {
        if ($mode === 'docker') {
            return true;
        }
        if ($mode === 'bt') {
            return false;
        }
    }
    return is_file('/usr/local/bin/nest-entrypoint.sh')
        || (is_file('/.dockerenv') && is_dir('/opt/nest-src'));
}

/**
 * 读取站点当前展示版本（assets/js/01-config.js 的 APP_VERSION，形如 V0.46）。
 * 读不到返回空串。
 */
function nest_upd_current_version($siteRoot)
{
    if (!is_string($siteRoot) || $siteRoot === '') {
        return '';
    }
    $file = rtrim($siteRoot, '/\\') . '/assets/js/01-config.js';
    if (!is_file($file) || !is_readable($file)) {
        return '';
    }
    $src = @file_get_contents($file);
    if (!is_string($src) || $src === '') {
        return '';
    }
    if (preg_match('/const\s+APP_VERSION\s*=\s*\'(V\d+\.\d+)\'\s*;/', $src, $m) === 1) {
        return (string)$m[1];
    }
    return '';
}

/* =========================================================
   源地址与删除路径白名单
   ========================================================= */

/**
 * 更新源 / 包地址校验：仅 https；仅当 allow_private_fetch 为 true（本地测试）时允许 http。
 * 拒绝 userinfo、控制字符 / 空白、超长地址与非 1-65535 端口。
 */
function nest_upd_is_valid_source_url($url, $allowHttp)
{
    if (!is_string($url)) {
        return false;
    }
    $url = trim($url);
    if ($url === '' || strlen($url) > 2048) {
        return false;
    }
    if (preg_match('/[\x00-\x20\x7F]/', $url) !== 0) {
        return false;
    }
    $parts = parse_url($url);
    if (!is_array($parts) || empty($parts['host']) || !isset($parts['scheme'])) {
        return false;
    }
    if (isset($parts['user']) || isset($parts['pass'])) {
        return false;
    }
    if (isset($parts['port'])) {
        if (!is_int($parts['port']) || $parts['port'] < 1 || $parts['port'] > 65535) {
            return false;
        }
    }
    $scheme = strtolower((string)$parts['scheme']);
    if ($scheme === 'https') {
        return true;
    }
    if ($allowHttp === true && $scheme === 'http') {
        return true;
    }
    return false;
}

/**
 * 解析本次应使用的更新源列表。
 * - config.php 显式配置了非空 update_manifest_urls 数组：严格校验（>10 项或任一项非法即整体失败，不静默跳过、不回退内置源）
 * - update_manifest_urls 存在但非数组：update_source_invalid
 * - 未配置或空数组：使用内置列表；内置为空返回 ok + code=unconfigured
 * 返回 ['ok'=>bool, 'code'=>'...', 'urls'=>array]
 */
function nest_upd_source_urls(array $cfg, array $builtin = NEST_UPD_BUILTIN_MANIFEST_URLS)
{
    $allowHttp = !empty($cfg['allow_private_fetch']);
    $useCfg = false;
    if (array_key_exists('update_manifest_urls', $cfg)) {
        if (!is_array($cfg['update_manifest_urls'])) {
            return ['ok' => false, 'code' => 'update_source_invalid', 'urls' => []];
        }
        if (count($cfg['update_manifest_urls']) > 0) {
            $useCfg = true;
        }
    }
    $list = $useCfg ? $cfg['update_manifest_urls'] : $builtin;
    if (!is_array($list)) {
        return ['ok' => false, 'code' => 'update_source_invalid', 'urls' => []];
    }
    if (count($list) === 0) {
        return ['ok' => true, 'code' => 'unconfigured', 'urls' => []];
    }
    if (count($list) > 10) {
        return ['ok' => false, 'code' => 'update_source_invalid', 'urls' => []];
    }
    $urls = [];
    foreach ($list as $item) {
        if (!nest_upd_is_valid_source_url($item, $allowHttp)) {
            return ['ok' => false, 'code' => 'update_source_invalid', 'urls' => []];
        }
        $urls[] = trim((string)$item);
    }
    $urls = array_values(array_unique($urls));
    return ['ok' => true, 'code' => 'ok', 'urls' => $urls];
}

/**
 * 升级包 delete 路径白名单：
 * - 仅允许 api/<单层>.php（禁删核心文件：bootstrap/auth/update/update-core）
 * - 仅允许 assets/css/**\/*.css 与 assets/js/**\/*.js（扩展名与目录对应）
 * - 拒绝空段、. / ..、反斜杠、NUL、盘符；
 * - 其它任何路径（index.html / schema.sql / install* / config.php / data/ / assets/img 等）一律非法。
 */
function nest_upd_is_valid_delete_path($path)
{
    if (!is_string($path) || $path === '') {
        return false;
    }
    if (strpos($path, '\\') !== false || strpos($path, "\0") !== false) {
        return false;
    }
    if (preg_match('/^[A-Za-z]:/', $path) === 1) {
        return false;
    }
    if (strpos($path, '/') === 0) {
        return false;
    }
    $segments = explode('/', $path);
    foreach ($segments as $seg) {
        if ($seg === '' || $seg === '.' || $seg === '..') {
            return false;
        }
    }
    if (preg_match('/^api\/[A-Za-z0-9_-]+\.php$/', $path) === 1) {
        $forbidden = ['api/bootstrap.php', 'api/auth.php', 'api/update.php', 'api/update-core.php'];
        return !in_array($path, $forbidden, true);
    }
    if (preg_match('/^assets\/(css|js)\/[A-Za-z0-9._\/-]+\.(css|js)$/', $path, $m) === 1) {
        if ($m[1] === 'css' && $m[2] === 'css') {
            return true;
        }
        if ($m[1] === 'js' && $m[2] === 'js') {
            return true;
        }
        return false;
    }
    return false;
}

/**
 * delete 数组校验：字符串数组、最多 200 项、每项合法、且必须已按字符串字典序严格非降序排列
 * （强制规范化顺序以消除签名歧义；正式签名工具输出前会自动排序）。
 */
function nest_upd_validate_delete_list($list)
{
    if (!is_array($list) || count($list) > 200) {
        return false;
    }
    foreach ($list as $item) {
        if (!nest_upd_is_valid_delete_path($item)) {
            return false;
        }
    }
    $sorted = $list;
    sort($sorted, SORT_STRING);
    if ($list !== $sorted) {
        return false;
    }
    return true;
}

/* =========================================================
   规范化签名消息
   ========================================================= */

/** 长度前缀字段编码：key:字节长度:value\n（PHP strlen 即 UTF-8 字节数） */
function nest_upd_canon_field($key, $value)
{
    $key = (string)$key;
    $value = (string)$value;
    return $key . ':' . strlen($value) . ':' . $value . "\n";
}

/** 公告规范化子串：null 返回空串；否则按 id / level / expires_at / text 固定键序拼接 4 段 */
function nest_upd_announcement_canon($ann)
{
    if ($ann === null) {
        return '';
    }
    if (!is_array($ann)) {
        return '';
    }
    $out = '';
    $out .= nest_upd_canon_field('id', isset($ann['id']) ? (string)$ann['id'] : '');
    $out .= nest_upd_canon_field('level', isset($ann['level']) ? (string)$ann['level'] : '');
    $out .= nest_upd_canon_field('expires_at', isset($ann['expires_at']) ? (string)$ann['expires_at'] : '');
    $out .= nest_upd_canon_field('text', isset($ann['text']) ? (string)$ann['text'] : '');
    return $out;
}

/** 把任意值安全转成字符串（数组 / 对象等异常类型按空串处理，避免 Array to string 警告） */
function nest_upd_canon_str($value)
{
    if (is_string($value)) {
        return $value;
    }
    if (is_int($value) || is_float($value)) {
        return (string)$value;
    }
    return '';
}

/**
 * 规范化待签消息（跨 PHP / Node 逐字节一致）：
 * "NEST-UPDATE-V1\n" + 8 个长度前缀字段（schema / version / channel / package_url / sha256 / size /
 * delete_hash / announcement_canon）。
 */
function nest_upd_manifest_signing_payload(array $m)
{
    $delete = [];
    if (isset($m['delete']) && is_array($m['delete'])) {
        foreach ($m['delete'] as $d) {
            $delete[] = is_string($d) ? $d : '';
        }
    }
    $deleteHash = hash('sha256', implode("\n", $delete));
    $ann = array_key_exists('announcement', $m) ? $m['announcement'] : null;
    $annCanon = nest_upd_announcement_canon($ann);
    $out = "NEST-UPDATE-V1\n";
    $out .= nest_upd_canon_field('schema', (string)(int)(isset($m['schema']) && is_int($m['schema']) ? $m['schema'] : 0));
    $out .= nest_upd_canon_field('version', nest_upd_canon_str(isset($m['version']) ? $m['version'] : ''));
    $out .= nest_upd_canon_field('channel', nest_upd_canon_str(isset($m['channel']) ? $m['channel'] : ''));
    $out .= nest_upd_canon_field('package_url', nest_upd_canon_str(isset($m['package_url']) ? $m['package_url'] : ''));
    $out .= nest_upd_canon_field('sha256', nest_upd_canon_str(isset($m['sha256']) ? $m['sha256'] : ''));
    $out .= nest_upd_canon_field('size', (string)(int)(isset($m['size']) && is_int($m['size']) ? $m['size'] : 0));
    $out .= nest_upd_canon_field('delete_hash', $deleteHash);
    $out .= nest_upd_canon_field('announcement_canon', $annCanon);
    return $out;
}

/* =========================================================
   清单字段白名单校验
   ========================================================= */

/**
 * 严格校验 ISO 8601 秒级时间（支持可选 1-6 位小数秒与 Z / ±HH:MM 偏移；拒绝不存在的日期）。
 */
function nest_upd_is_valid_expires_at($value)
{
    if (!is_string($value) || $value === '') {
        return false;
    }
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/', $value, $m) !== 1) {
        return false;
    }
    $year = (int)$m[1];
    $month = (int)$m[2];
    $day = (int)$m[3];
    $hour = (int)$m[4];
    $minute = (int)$m[5];
    $second = (int)$m[6];
    if ($year < 1 || $year > 32767) {
        return false;
    }
    if (!checkdate($month, $day, $year)) {
        return false;
    }
    if ($hour > 23 || $minute > 59 || $second > 59) {
        return false;
    }
    $offset = (string)$m[8];
    if ($offset !== 'Z') {
        $oh = (int)substr($offset, 1, 2);
        $om = (int)substr($offset, 4, 2);
        if ($oh > 14 || $om > 59) {
            return false;
        }
    }
    if (strtotime($value) === false) {
        return false;
    }
    return true;
}

/**
 * 公告对象校验与规范化；$ann 为 null 返回 ok + null；否则校验 4 字段。
 * 返回 ['ok'=>bool, 'announcement'=>array|null]
 */
function nest_upd_validate_announcement($ann)
{
    if ($ann === null) {
        return ['ok' => true, 'announcement' => null];
    }
    if (!is_array($ann)) {
        return ['ok' => false, 'announcement' => null];
    }
    foreach (['id', 'level', 'expires_at', 'text'] as $k) {
        if (!array_key_exists($k, $ann)) {
            return ['ok' => false, 'announcement' => null];
        }
    }
    $id = $ann['id'];
    $level = $ann['level'];
    $expires = $ann['expires_at'];
    $text = $ann['text'];
    if (!is_string($id) || preg_match('/^[A-Za-z0-9._-]{1,64}$/', $id) !== 1) {
        return ['ok' => false, 'announcement' => null];
    }
    if (!is_string($level) || !in_array($level, ['info', 'warn', 'critical'], true)) {
        return ['ok' => false, 'announcement' => null];
    }
    if (!is_string($expires)) {
        return ['ok' => false, 'announcement' => null];
    }
    if ($expires !== '' && !nest_upd_is_valid_expires_at($expires)) {
        return ['ok' => false, 'announcement' => null];
    }
    if (!is_string($text)) {
        return ['ok' => false, 'announcement' => null];
    }
    if (trim($text) === '') {
        return ['ok' => false, 'announcement' => null];
    }
    $charLen = function_exists('mb_strlen') ? (int)mb_strlen($text, 'UTF-8') : strlen($text);
    if ($charLen > 500 || strlen($text) > 2048) {
        return ['ok' => false, 'announcement' => null];
    }
    if (preg_match('/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]/', $text) !== 0) {
        return ['ok' => false, 'announcement' => null];
    }
    return ['ok' => true, 'announcement' => [
        'id' => $id,
        'level' => $level,
        'expires_at' => $expires,
        'text' => $text,
    ]];
}

/**
 * 清单字段白名单校验（不验签）：
 * 必需 9 键齐全（announcement 可为 null，用 array_key_exists 判断），逐字段严格类型 / 长度 / 格式；
 * 允许多余键存在但不采信（重新按固定 9 键 + 固定键序组装 $normalized）。
 * 返回 ['ok'=>bool, 'code'=>..., 'manifest'=>array]
 */
function nest_upd_validate_manifest_fields($raw, $allowHttp)
{
    $bad = ['ok' => false, 'code' => 'bad_manifest', 'manifest' => []];
    if (!is_array($raw)) {
        return $bad;
    }
    foreach (['schema', 'version', 'channel', 'package_url', 'sha256', 'size', 'delete', 'announcement', 'signature'] as $k) {
        if (!array_key_exists($k, $raw)) {
            return $bad;
        }
    }
    if (!is_int($raw['schema']) || $raw['schema'] !== 1) {
        return $bad;
    }
    if (!is_string($raw['version']) || preg_match('/^V\d+\.\d+$/', $raw['version']) !== 1) {
        return $bad;
    }
    if ($raw['channel'] !== 'stable') {
        return $bad;
    }
    if (!nest_upd_is_valid_source_url($raw['package_url'], $allowHttp)) {
        return $bad;
    }
    if (!is_string($raw['sha256']) || preg_match('/^[0-9a-f]{64}$/', $raw['sha256']) !== 1) {
        return $bad;
    }
    if (!is_int($raw['size']) || $raw['size'] < 1 || $raw['size'] > 16777216) {
        return $bad;
    }
    if (!nest_upd_validate_delete_list($raw['delete'])) {
        return $bad;
    }
    if (!is_string($raw['signature']) || preg_match('/^[0-9a-f]{128}$/', $raw['signature']) !== 1) {
        return $bad;
    }
    $annRes = nest_upd_validate_announcement($raw['announcement']);
    if (empty($annRes['ok'])) {
        return $bad;
    }
    $normalized = [
        'schema' => 1,
        'version' => $raw['version'],
        'channel' => 'stable',
        'package_url' => $raw['package_url'],
        'sha256' => $raw['sha256'],
        'size' => $raw['size'],
        'delete' => array_values($raw['delete']),
        'announcement' => $annRes['announcement'],
        'signature' => $raw['signature'],
    ];
    return ['ok' => true, 'code' => 'ok', 'manifest' => $normalized];
}

/* =========================================================
   验签
   ========================================================= */

/**
 * 对已规范化的清单（含 signature）做 Ed25519 验签：
 * 只校验验签必需的字段类型 / 长度并拼接待签消息后调 sodium；不重复卡 package_url 的 scheme
 * （scheme 校验在首次抓取的字段校验阶段完成，避免本地缓存因 allowHttp 变化被误拒）。
 * 返回 ['ok'=>bool, 'code'=>..., 'manifest'=>normalized]
 */
function nest_upd_verify_normalized_signature($normalized, $publicKeyHex)
{
    if (!is_array($normalized)) {
        return ['ok' => false, 'code' => 'bad_manifest'];
    }
    if (!function_exists('sodium_crypto_sign_verify_detached')) {
        return ['ok' => false, 'code' => 'sodium_missing'];
    }
    if (!is_string($publicKeyHex) || preg_match('/^[0-9a-f]{64}$/', $publicKeyHex) !== 1) {
        return ['ok' => false, 'code' => 'bad_signature'];
    }
    $pubBin = hex2bin($publicKeyHex);
    if ($pubBin === false || strlen($pubBin) !== 32) {
        return ['ok' => false, 'code' => 'bad_signature'];
    }
    $sigHex = isset($normalized['signature']) && is_string($normalized['signature']) ? $normalized['signature'] : '';
    if (preg_match('/^[0-9a-f]{128}$/', $sigHex) !== 1) {
        return ['ok' => false, 'code' => 'bad_signature'];
    }
    $sigBin = hex2bin($sigHex);
    if ($sigBin === false || strlen($sigBin) !== 64) {
        return ['ok' => false, 'code' => 'bad_signature'];
    }
    $payload = nest_upd_manifest_signing_payload($normalized);
    $ok = sodium_crypto_sign_verify_detached($sigBin, $payload, $pubBin);
    if ($ok !== true) {
        return ['ok' => false, 'code' => 'bad_signature'];
    }
    return ['ok' => true, 'code' => 'ok', 'manifest' => $normalized];
}

/**
 * 完整校验 + 验签：先严格校验字段，再验签。
 */
function nest_upd_verify_manifest($raw, $publicKeyHex, $allowHttp)
{
    $res = nest_upd_validate_manifest_fields($raw, $allowHttp);
    if (empty($res['ok'])) {
        return ['ok' => false, 'code' => isset($res['code']) ? $res['code'] : 'bad_manifest'];
    }
    if (!function_exists('sodium_crypto_sign_verify_detached')) {
        return ['ok' => false, 'code' => 'sodium_missing'];
    }
    return nest_upd_verify_normalized_signature($res['manifest'], $publicKeyHex);
}

/* =========================================================
   出站拉取（多源回退）
   ========================================================= */

/**
 * 依次尝试各更新源拉取并验签清单（全部出站经 nest_http_get：超时 / 体积上限 / SSRF 防护）。
 * - 网络异常 / 非 200 / overflow / 空 body：视为抓取失败，继续下一源
 * - 200 但非 JSON / 字段非法 / 验签失败：记录 $last200Failure（bad_manifest 或 bad_signature），继续下一源
 * - 全部失败：有 200 内容失败则暴露该短码，否则 update_fetch_failed；绝不把异常原文放进返回值
 * 返回 ['ok'=>bool, 'code'=>..., 'manifest'=>array]
 */
function nest_upd_fetch_manifest(array $urls, $allowHttp, $publicKeyHex = NEST_UPD_PUBLIC_KEY_HEX)
{
    if (!function_exists('sodium_crypto_sign_verify_detached')) {
        return ['ok' => false, 'code' => 'sodium_missing'];
    }
    $last200Failure = '';
    foreach ($urls as $url) {
        if (!is_string($url) || $url === '') {
            continue;
        }
        try {
            $res = nest_http_get($url, ['Accept: application/json'], NEST_UPD_HTTP_TIMEOUT, NEST_UPD_MANIFEST_MAX_BYTES);
        } catch (Throwable $e) {
            continue;
        }
        if (!is_array($res)) {
            continue;
        }
        $status = isset($res['status']) ? (int)$res['status'] : 0;
        $overflow = !empty($res['overflow']);
        $body = isset($res['body']) && is_string($res['body']) ? $res['body'] : '';
        if ($status !== 200 || $overflow || $body === '') {
            continue;
        }
        $decoded = json_decode($body, true);
        if (!is_array($decoded)) {
            $last200Failure = 'bad_manifest';
            continue;
        }
        $vres = nest_upd_verify_manifest($decoded, $publicKeyHex, $allowHttp);
        if (!empty($vres['ok'])) {
            return ['ok' => true, 'code' => 'ok', 'manifest' => $vres['manifest']];
        }
        $code = isset($vres['code']) && is_string($vres['code']) ? $vres['code'] : 'bad_manifest';
        if ($code === 'sodium_missing') {
            return ['ok' => false, 'code' => 'sodium_missing'];
        }
        if ($code !== 'bad_manifest' && $code !== 'bad_signature') {
            $code = 'bad_manifest';
        }
        $last200Failure = $code;
    }
    if ($last200Failure !== '') {
        return ['ok' => false, 'code' => $last200Failure];
    }
    return ['ok' => false, 'code' => 'update_fetch_failed'];
}

/* =========================================================
   更新包下载与多候选回退（不读写站点文件，仅经 nest_http_get 拉字节并核哈希）
   ========================================================= */

/**
 * 根据已验签的 package_url 推导有序下载候选（首元素恒为 package_url 本身）：
 * - 仅当 package_url 严格匹配 jsDelivr 版本 tag 更新包模板且 tag 与包版本一致时，追加同仓 GitHub raw 与 GitHub Release 两个备用候选；
 * - 其它自定义包地址（含本地测试 http 假源）只返回主地址本身，不擅自构造外网候选。
 */
function nest_upd_package_fallback_urls($packageUrl, $allowHttp = false)
{
    if (!is_string($packageUrl) || $packageUrl === '') {
        return [];
    }
    $primary = trim($packageUrl);
    if (!nest_upd_is_valid_source_url($primary, (bool)$allowHttp)) {
        return [];
    }
    $urls = [$primary];
    if (preg_match('~^https://cdn\.jsdelivr\.net/gh/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)@(V\d+\.\d+)/packages/(V\d+\.\d+)/nest-ledger-update\.zip$~', $primary, $m) === 1
        && $m[3] === $m[4]
        && $m[1] !== '.' && $m[1] !== '..' && $m[2] !== '.' && $m[2] !== '..') {
        $raw = 'https://raw.githubusercontent.com/' . $m[1] . '/' . $m[2] . '/' . $m[3] . '/packages/' . $m[4] . '/nest-ledger-update.zip';
        $rel = 'https://github.com/' . $m[1] . '/' . $m[2] . '/releases/download/' . $m[3] . '/nest-ledger-update.zip';
        foreach ([$raw, $rel] as $u) {
            if (nest_upd_is_valid_source_url($u, (bool)$allowHttp)) {
                $urls[] = $u;
            }
        }
    }
    return array_values(array_unique($urls));
}

/**
 * 按有序候选 URL 下载更新包字节并逐个核对 size 与 sha256：
 * - 网络异常、非 200、overflow、空 body：继续下一候选；
 * - HTTP 200 但 size / sha256 不符：丢弃字节并继续下一候选（签名哈希固定，错内容永不采用）；
 * - 全部失败：若见过 200 但哈希不符返回 bad_hash，否则返回 package_fetch_failed。
 * 返回 ['ok'=>bool, 'code'=>..., 'body'=>..., 'host'=>...]，不落任何文件。
 */
function nest_upd_fetch_package_bytes(array $candidateUrls, $expectedSize, $expectedSha256, $allowHttp = false, $timeoutSec = 45)
{
    $badRet = function ($code) {
        return ['ok' => false, 'code' => $code, 'body' => '', 'host' => ''];
    };
    if ((!is_int($expectedSize) && !is_string($expectedSize)) || preg_match('/^\d+$/', (string)$expectedSize) !== 1) {
        return $badRet('bad_hash');
    }
    $expectedSize = (int)$expectedSize;
    if ($expectedSize < 1 || $expectedSize > NEST_UPD_PACKAGE_MAX_BYTES || !is_string($expectedSha256) || preg_match('/^[0-9a-f]{64}$/', $expectedSha256) !== 1) {
        return $badRet('bad_hash');
    }
    $t = (int)$timeoutSec;
    if ($t < 5 || $t > 120) {
        $t = 45;
    }
    $sawBadHash = false;
    foreach ($candidateUrls as $u) {
        if (!is_string($u) || !nest_upd_is_valid_source_url($u, (bool)$allowHttp)) {
            continue;
        }
        $res = null;
        try {
            $res = nest_http_get($u, ['Accept: application/zip, application/octet-stream'], $t, NEST_UPD_PACKAGE_MAX_BYTES);
        } catch (Throwable $e) {
            $res = null;
        }
        if (!is_array($res)
            || !isset($res['status']) || (int)$res['status'] !== 200
            || !empty($res['overflow'])
            || !isset($res['body']) || !is_string($res['body']) || $res['body'] === '') {
            continue;
        }
        $body = $res['body'];
        if (strlen($body) === $expectedSize && hash_equals($expectedSha256, hash('sha256', $body))) {
            $parts = parse_url($u);
            $host = is_array($parts) && isset($parts['host']) ? (string)$parts['host'] : '';
            return ['ok' => true, 'code' => 'ok', 'body' => $body, 'host' => $host];
        }
        $sawBadHash = true;
    }
    return $badRet($sawBadHash ? 'bad_hash' : 'package_fetch_failed');
}

/* =========================================================
   本地缓存（data/update/manifest-cache.json）
   ========================================================= */

function nest_upd_cache_path($siteRoot)
{
    return rtrim((string)$siteRoot, '/\\') . '/data/update/manifest-cache.json';
}

/**
 * 重验缓存清单：只做验签必需的结构 / 类型检查 + 签名校验（不重复卡 package_url scheme），
 * 通过后按固定 9 键重组返回，确保缓存中夹带的多余字段不会外溢。
 */
function nest_upd_verify_cached_manifest($cached, $publicKeyHex)
{
    $bad = ['ok' => false, 'code' => 'bad_manifest'];
    if (!is_array($cached)) {
        return $bad;
    }
    foreach (['schema', 'version', 'channel', 'package_url', 'sha256', 'size', 'delete', 'announcement', 'signature'] as $k) {
        if (!array_key_exists($k, $cached)) {
            return $bad;
        }
    }
    if (!is_int($cached['schema']) || $cached['schema'] !== 1) {
        return $bad;
    }
    if (!is_string($cached['version']) || preg_match('/^V\d+\.\d+$/', $cached['version']) !== 1) {
        return $bad;
    }
    if (!is_string($cached['channel']) || $cached['channel'] !== 'stable') {
        return $bad;
    }
    if (!is_string($cached['package_url']) || $cached['package_url'] === '') {
        return $bad;
    }
    if (!is_string($cached['sha256']) || preg_match('/^[0-9a-f]{64}$/', $cached['sha256']) !== 1) {
        return $bad;
    }
    if (!is_int($cached['size'])) {
        return $bad;
    }
    if (!is_array($cached['delete'])) {
        return $bad;
    }
    $delete = [];
    foreach ($cached['delete'] as $d) {
        if (!is_string($d)) {
            return $bad;
        }
        $delete[] = $d;
    }
    $ann = $cached['announcement'];
    if ($ann !== null) {
        if (!is_array($ann)) {
            return $bad;
        }
        foreach (['id', 'level', 'expires_at', 'text'] as $k) {
            if (!array_key_exists($k, $ann) || !is_string($ann[$k])) {
                return $bad;
            }
        }
        $ann = [
            'id' => $ann['id'],
            'level' => $ann['level'],
            'expires_at' => $ann['expires_at'],
            'text' => $ann['text'],
        ];
    }
    if (!is_string($cached['signature']) || preg_match('/^[0-9a-f]{128}$/', $cached['signature']) !== 1) {
        return $bad;
    }
    $normalized = [
        'schema' => 1,
        'version' => $cached['version'],
        'channel' => 'stable',
        'package_url' => $cached['package_url'],
        'sha256' => $cached['sha256'],
        'size' => $cached['size'],
        'delete' => $delete,
        'announcement' => $ann,
        'signature' => $cached['signature'],
    ];
    return nest_upd_verify_normalized_signature($normalized, $publicKeyHex);
}

/**
 * 读取缓存并重新验签：文件不存在 / JSON 非法 / 结构不符 / 验签失败一律返回 null（视同无缓存）。
 * 返回 ['fetched_at'=>int, 'manifest'=>array] 或 null。
 */
function nest_upd_read_cache($siteRoot, $publicKeyHex = NEST_UPD_PUBLIC_KEY_HEX)
{
    $path = nest_upd_cache_path($siteRoot);
    if (!is_file($path) || !is_readable($path)) {
        return null;
    }
    $raw = @file_get_contents($path);
    if (!is_string($raw) || $raw === '') {
        return null;
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        return null;
    }
    if (!isset($data['fetched_at']) || !is_int($data['fetched_at'])) {
        return null;
    }
    if (!isset($data['manifest']) || !is_array($data['manifest'])) {
        return null;
    }
    $vres = nest_upd_verify_cached_manifest($data['manifest'], $publicKeyHex);
    if (empty($vres['ok'])) {
        return null;
    }
    return ['fetched_at' => (int)$data['fetched_at'], 'manifest' => $vres['manifest']];
}

/**
 * 原子写入缓存：同目录临时文件 + LOCK_EX 写入完整后 rename 覆盖。
 */
function nest_upd_write_cache($siteRoot, array $manifest)
{
    $path = nest_upd_cache_path($siteRoot);
    $dir = dirname($path);
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    if (!is_dir($dir) || !is_writable($dir)) {
        return false;
    }
    $json = json_encode(['fetched_at' => time(), 'manifest' => $manifest], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (!is_string($json)) {
        return false;
    }
    $tmp = $path . '.tmp-' . bin2hex(random_bytes(6));
    $written = @file_put_contents($tmp, $json, LOCK_EX);
    if ($written === false || $written !== strlen($json)) {
        @unlink($tmp);
        return false;
    }
    if (!@rename($tmp, $path)) {
        @unlink($tmp);
        return false;
    }
    return true;
}

/* =========================================================
   版本比较与公告关闭状态
   ========================================================= */

/** 远端版本是否高于本地版本（两者都须形如 V主.次） */
function nest_upd_is_newer_version($remote, $local)
{
    if (!is_string($remote) || !is_string($local)) {
        return false;
    }
    if ($remote === '' || $local === '') {
        return false;
    }
    if (preg_match('/^V\d+\.\d+$/', $remote) !== 1 || preg_match('/^V\d+\.\d+$/', $local) !== 1) {
        return false;
    }
    return version_compare(substr($remote, 1), substr($local, 1), '>');
}

/** 读取公告关闭映射：id => 关闭时间戳；按时间倒序保留最近 50 条 */
function nest_upd_dismissed_map($pdo)
{
    $raw = nest_state_get($pdo, NEST_UPD_DISMISS_STATE_KEY, '');
    $data = is_string($raw) ? json_decode($raw, true) : null;
    if (!is_array($data)) {
        $data = [];
    }
    $out = [];
    foreach ($data as $id => $ts) {
        $idStr = is_string($id) ? $id : (string)$id;
        if (preg_match('/^[A-Za-z0-9._-]{1,64}$/', $idStr) !== 1) {
            continue;
        }
        if (!is_int($ts) && !is_float($ts) && !is_numeric($ts)) {
            continue;
        }
        $out[$idStr] = (int)$ts;
    }
    arsort($out);
    return array_slice($out, 0, 50, true);
}

/** 记录某公告已关闭（幂等）：更新映射、按时间倒序截断保留 50 条并写回 app_state */
function nest_upd_dismiss_id($pdo, $id)
{
    try {
        if (!is_string($id) || preg_match('/^[A-Za-z0-9._-]{1,64}$/', $id) !== 1) {
            return false;
        }
        $map = nest_upd_dismissed_map($pdo);
        $map[$id] = time();
        arsort($map);
        $map = array_slice($map, 0, 50, true);
        $json = json_encode($map, JSON_UNESCAPED_SLASHES);
        if (!is_string($json)) {
            return false;
        }
        nest_state_set($pdo, NEST_UPD_DISMISS_STATE_KEY, $json);
        return true;
    } catch (Throwable $e) {
        return false;
    }
}

/**
 * 读取服务端关闭记忆（已升版本 / 已读公告）：固定返回 ['version' => string|null, 'annId' => string|null]。
 * 只采信新格式（v=2）：version = 已升版本（升级成功后写入），annId = 已读公告（关闭公告后写入）。
 * 旧格式（无 v 标记，V0.51 及之前「稍后再说」写入）一律忽略，返回 null 字段；
 * 只认合法版本（V主.次，≤16）与合法公告 id（[A-Za-z0-9._-]{1,64}）；容错解析失败返回 null 字段。
 */
function nest_upd_popup_dismiss_get($pdo)
{
    $out = ['version' => null, 'annId' => null];
    try {
        $raw = nest_state_get($pdo, NEST_UPD_POPUP_DISMISS_KEY, '');
        $data = is_string($raw) ? json_decode($raw, true) : null;
        if (!is_array($data) || !isset($data['v']) || $data['v'] !== 2) {
            return $out;
        }
        if (isset($data['version']) && is_string($data['version'])
            && strlen($data['version']) <= 16 && preg_match('/^V\d+\.\d+$/', $data['version']) === 1) {
            $out['version'] = $data['version'];
        }
        if (isset($data['annId']) && is_string($data['annId'])
            && preg_match('/^[A-Za-z0-9._-]{1,64}$/', $data['annId']) === 1) {
            $out['annId'] = $data['annId'];
        }
    } catch (Throwable $e) {
        return ['version' => null, 'annId' => null];
    }
    return $out;
}

/**
 * 写入服务端关闭记忆（整条覆盖，供 popup_dismiss 动作使用）：$version 为已升版本、$annId 为已读公告，
 * 允许空串（表示该项未记录）；写新格式 {version, annId, ts, v:2}。参数非法或写库失败返回 false。
 */
function nest_upd_popup_dismiss_set($pdo, $version, $annId)
{
    try {
        if (!is_string($version) || !is_string($annId)) {
            return false;
        }
        if ($version !== '' && (strlen($version) > 16 || preg_match('/^V\d+\.\d+$/', $version) !== 1)) {
            return false;
        }
        if ($annId !== '' && preg_match('/^[A-Za-z0-9._-]{1,64}$/', $annId) !== 1) {
            return false;
        }
        $json = json_encode(['version' => $version, 'annId' => $annId, 'ts' => time(), 'v' => 2], JSON_UNESCAPED_SLASHES);
        if (!is_string($json)) {
            return false;
        }
        nest_state_set($pdo, NEST_UPD_POPUP_DISMISS_KEY, $json);
        return true;
    } catch (Throwable $e) {
        return false;
    }
}

/**
 * 合并记录「已升版本」或「已读公告」（服务端真实动作写入，弹窗「稍后再说」不调用）：
 * - $version 非空：记为已升版本（apply 成功后调用），保留已记录的 annId；
 * - $annId 非空：记为已读公告（公告 dismiss 成功后调用），保留已记录的 version；
 * - 两项都为空：不写入，返回 true。
 * 写新格式 {version, annId, ts, v:2}；参数非法或写库失败返回 false。
 */
function nest_upd_popup_record($pdo, $version, $annId)
{
    try {
        if (!is_string($version) || !is_string($annId)) {
            return false;
        }
        if ($version !== '' && (strlen($version) > 16 || preg_match('/^V\d+\.\d+$/', $version) !== 1)) {
            return false;
        }
        if ($annId !== '' && preg_match('/^[A-Za-z0-9._-]{1,64}$/', $annId) !== 1) {
            return false;
        }
        if ($version === '' && $annId === '') {
            return true;
        }
        $cur = nest_upd_popup_dismiss_get($pdo);
        $nextVer = $version !== '' ? $version : ($cur['version'] !== null ? $cur['version'] : '');
        $nextAnn = $annId !== '' ? $annId : ($cur['annId'] !== null ? $cur['annId'] : '');
        $json = json_encode(['version' => $nextVer, 'annId' => $nextAnn, 'ts' => time(), 'v' => 2], JSON_UNESCAPED_SLASHES);
        if (!is_string($json)) {
            return false;
        }
        nest_state_set($pdo, NEST_UPD_POPUP_DISMISS_KEY, $json);
        return true;
    } catch (Throwable $e) {
        return false;
    }
}

/**
 * 过滤出当前可见公告（纯函数）：无公告 / 已关闭 / 已过期均返回 null；
 * 否则返回固定四键数组 id / level / expires_at / text。
 */
function nest_upd_visible_announcement($manifest, array $dismissedMap, $nowTs = null)
{
    if (!is_array($manifest) || !array_key_exists('announcement', $manifest)) {
        return null;
    }
    $ann = $manifest['announcement'];
    if (!is_array($ann)) {
        return null;
    }
    foreach (['id', 'level', 'expires_at', 'text'] as $k) {
        if (!array_key_exists($k, $ann) || !is_string($ann[$k])) {
            return null;
        }
    }
    if (isset($dismissedMap[$ann['id']])) {
        return null;
    }
    $now = $nowTs !== null ? (int)$nowTs : time();
    if ($ann['expires_at'] !== '') {
        $exp = strtotime($ann['expires_at']);
        if ($exp === false || $exp <= $now) {
            return null;
        }
    }
    return [
        'id' => $ann['id'],
        'level' => $ann['level'],
        'expires_at' => $ann['expires_at'],
        'text' => $ann['text'],
    ];
}

/* =========================================================
   H2 区：宝塔覆盖与回滚核心
   ========================================================= */

/** 读取小端无符号 16 位整数（越界返回 -1） */
function nest_upd_u16($bin, $off)
{
    if (!is_string($bin) || $off < 0 || $off + 2 > strlen($bin)) {
        return -1;
    }
    $a = unpack('v', substr($bin, $off, 2));
    return is_array($a) && isset($a[1]) ? (int)$a[1] : -1;
}

/** 读取小端无符号 32 位整数（越界返回 -1） */
function nest_upd_u32($bin, $off)
{
    if (!is_string($bin) || $off < 0 || $off + 4 > strlen($bin)) {
        return -1;
    }
    $a = unpack('V', substr($bin, $off, 4));
    if (!is_array($a) || !isset($a[1])) {
        return -1;
    }
    $v = (int)$a[1];
    if ($v < 0) {
        $v += 4294967296;
    }
    return $v;
}

/**
 * 覆盖路径白名单（纯字符串判定）：
 * - 仅允许 index.html、schema.sql、单层 api/*.php（拒绝 api/setup.php）、
 *   assets/css/**\/*.css、assets/js/**\/*.js、assets/img/**\/*.(webp|png|jpg|jpeg|svg|ico)
 * - 拒绝隐藏段、大小写绕过的 config / install / data / tests / tools 路径、非 ASCII 与控制字符
 */
function nest_upd_is_allowed_overwrite_path($rel)
{
    if (!is_string($rel) || $rel === '' || strlen($rel) > 200) {
        return false;
    }
    if (strpos($rel, '\\') !== false || strpos($rel, "\0") !== false || strpos($rel, '..') !== false) {
        return false;
    }
    if (preg_match('/[\x00-\x20\x7F]/', $rel) === 1) {
        return false;
    }
    if (preg_match('/^[A-Za-z]:/', $rel) === 1 || strpos($rel, '/') === 0) {
        return false;
    }
    if (preg_match('/[^\x20-\x7E]/', $rel) === 1) {
        return false;
    }
    $segments = explode('/', $rel);
    foreach ($segments as $seg) {
        if ($seg === '' || $seg === '.' || $seg === '..' || $seg[0] === '.') {
            return false;
        }
    }
    $l = strtolower($rel);
    if (in_array($l, ['config.php', 'nest.config.php', 'config.example.php'], true)) {
        return false;
    }
    if ($l === 'install' || strpos($l, 'install/') === 0 || strpos($l, 'install.') === 0) {
        return false;
    }
    if (strpos($l, 'data/') === 0 || strpos($l, 'tests/') === 0 || strpos($l, 'tools/') === 0) {
        return false;
    }
    if ($rel === 'index.html' || $rel === 'schema.sql') {
        return true;
    }
    if (preg_match('/^api\/[A-Za-z0-9_-]+\.php$/', $rel) === 1 && $rel !== 'api/setup.php') {
        return true;
    }
    if (preg_match('/^assets\/css\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*\.css$/', $rel) === 1) {
        return true;
    }
    if (preg_match('/^assets\/js\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*\.js$/', $rel) === 1) {
        return true;
    }
    if (preg_match('/^assets\/img\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*\.(webp|png|jpg|jpeg|svg|ico)$/', $rel) === 1) {
        return true;
    }
    return false;
}

/**
 * 目标层安全检查（只读）：祖先目录不得为符号链接、目标不得为非普通文件、
 * 最近已存在祖先目录的真实路径必须位于站点根内。
 */
function nest_upd_is_safe_target($siteRoot, $rel)
{
    try {
        if (!is_string($siteRoot) || $siteRoot === '') {
            return false;
        }
        if (!nest_upd_is_allowed_overwrite_path($rel)) {
            return false;
        }
        $rootReal = realpath($siteRoot);
        if ($rootReal === false) {
            return false;
        }
        $rootNorm = rtrim(str_replace('\\', '/', $rootReal), '/');
        $base = rtrim($siteRoot, '/\\');
        $segments = explode('/', $rel);
        $cur = $base;
        $parentCount = count($segments) - 1;
        for ($i = 0; $i < $parentCount; $i++) {
            $cur .= '/' . $segments[$i];
            if (is_link($cur)) {
                return false;
            }
            if (file_exists($cur) && !is_dir($cur)) {
                return false;
            }
        }
        $target = $base . '/' . $rel;
        if (is_link($target)) {
            return false;
        }
        if (file_exists($target) && !is_file($target)) {
            return false;
        }
        $anc = dirname($target);
        while ($anc !== '' && $anc !== '.' && !file_exists($anc)) {
            $parent = dirname($anc);
            if ($parent === $anc) {
                break;
            }
            $anc = $parent;
        }
        $ancReal = realpath($anc);
        if ($ancReal === false) {
            return false;
        }
        $ancNorm = rtrim(str_replace('\\', '/', $ancReal), '/');
        if ($rootNorm === '') {
            return false;
        }
        if ($ancNorm === $rootNorm || strpos($ancNorm, $rootNorm . '/') === 0) {
            return true;
        }
        return false;
    } catch (Throwable $e) {
        return false;
    }
}

/**
 * 纯 PHP Central Directory 门卫：直接解析 ZIP 原始字节，严格校验全部条目
 * （路径白名单、无重复、无目录 / symlink、仅 STORED / DEFLATE、体积上限、必须含 index.html），
 * 全部通过才返回可逐文件读取的规范条目清单。任何不符统一返回 zip_unsupported。
 */
function nest_upd_inspect_zip($zipPath)
{
    $bad = ['ok' => false, 'code' => 'zip_unsupported'];
    try {
        if (!is_string($zipPath) || $zipPath === '' || !is_file($zipPath) || !is_readable($zipPath)) {
            return $bad;
        }
        $len = @filesize($zipPath);
        if ($len === false) {
            $rawAll = @file_get_contents($zipPath);
            $len = is_string($rawAll) ? strlen($rawAll) : 0;
        }
        $len = (int)$len;
        if ($len < 1 || $len > NEST_UPD_PACKAGE_MAX_BYTES) {
            return $bad;
        }
        $bin = @file_get_contents($zipPath);
        if (!is_string($bin) || strlen($bin) !== $len || $len < 22) {
            return $bad;
        }
        /* 找真 EOCD：注释长度恰好落到文件末尾；多个满足取最后一个 */
        $start = max(0, $len - 65557);
        $tail = substr($bin, $start);
        $tailLen = strlen($tail);
        $eocdPos = -1;
        $pos = 0;
        while ($pos <= $tailLen - 4) {
            $p = strpos($tail, "PK\x05\x06", $pos);
            if ($p === false) {
                break;
            }
            if ($p + 22 <= $tailLen) {
                $clen = nest_upd_u16($tail, $p + 20);
                if ($clen >= 0 && $start + $p + 22 + $clen === $len) {
                    $eocdPos = $start + $p;
                }
            }
            $pos = $p + 1;
        }
        if ($eocdPos < 0 || $eocdPos + 22 > $len) {
            return $bad;
        }
        $disk = nest_upd_u16($bin, $eocdPos + 4);
        $cdDisk = nest_upd_u16($bin, $eocdPos + 6);
        $diskCnt = nest_upd_u16($bin, $eocdPos + 8);
        $cnt = nest_upd_u16($bin, $eocdPos + 10);
        $cdSize = nest_upd_u32($bin, $eocdPos + 12);
        $cdOff = nest_upd_u32($bin, $eocdPos + 16);
        if ($disk !== 0 || $cdDisk !== 0 || $diskCnt !== $cnt) {
            return $bad;
        }
        if ($cnt < 0 || $cdSize < 0 || $cdOff < 0) {
            return $bad;
        }
        /* 拒绝 Zip64 */
        if ($cnt === 0xFFFF || $cdSize === 0xFFFFFFFF || $cdOff === 0xFFFFFFFF) {
            return $bad;
        }
        if ($cnt < 1 || $cnt > NEST_UPD_ZIP_MAX_ENTRIES) {
            return $bad;
        }
        if ($cdOff + $cdSize !== $eocdPos) {
            return $bad;
        }
        $entries = [];
        $seen = [];
        $totalSize = 0;
        $p = $cdOff;
        $cdEnd = $cdOff + $cdSize;
        for ($i = 0; $i < $cnt; $i++) {
            if ($p + 46 > $cdEnd || $p + 46 > $len || substr($bin, $p, 4) !== "PK\x01\x02") {
                return $bad;
            }
            $method = nest_upd_u16($bin, $p + 10);
            $compSize = nest_upd_u32($bin, $p + 20);
            $usize = nest_upd_u32($bin, $p + 24);
            $nlen = nest_upd_u16($bin, $p + 28);
            $elen = nest_upd_u16($bin, $p + 30);
            $clen = nest_upd_u16($bin, $p + 32);
            $ext = nest_upd_u32($bin, $p + 38);
            if ($method < 0 || $compSize < 0 || $usize < 0 || $nlen < 0 || $elen < 0 || $clen < 0 || $ext < 0) {
                return $bad;
            }
            if ($p + 46 + $nlen > $len) {
                return $bad;
            }
            $name = substr($bin, $p + 46, $nlen);
            if (strlen($name) !== $nlen) {
                return $bad;
            }
            $step = 46 + $nlen + $elen + $clen;
            if ($p + $step > $cdEnd || $p + $step > $len) {
                return $bad;
            }
            $p += $step;
            /* 条目类型：仅允许普通文件 0x8000 或 DOS 普通写入器 0，且名字不以 / 结尾 */
            $ftype = ($ext >> 16) & 0xF000;
            if ($ftype !== 0x8000 && $ftype !== 0) {
                return $bad;
            }
            if ($name === '' || substr($name, -1) === '/') {
                return $bad;
            }
            /* 压缩方式：仅 STORED(0) / DEFLATE(8)，且 deflate 需 zlib 可用 */
            if ($method !== 0 && $method !== 8) {
                return $bad;
            }
            if ($method === 8 && (!extension_loaded('zlib') || !function_exists('gzinflate'))) {
                return $bad;
            }
            if (strpos($name, '\\') !== false || strpos($name, "\0") !== false) {
                return $bad;
            }
            if (preg_match('/[^\x20-\x7E]/', $name) !== 0) {
                return $bad;
            }
            if (!nest_upd_is_allowed_overwrite_path($name)) {
                return $bad;
            }
            if (isset($seen[$name])) {
                return $bad;
            }
            $seen[$name] = true;
            if ($usize > NEST_UPD_ZIP_MAX_ENTRY_BYTES) {
                return $bad;
            }
            $totalSize += $usize;
            if ($totalSize > NEST_UPD_ZIP_MAX_TOTAL_BYTES) {
                return $bad;
            }
            if ($usize > 0 && $compSize === 0) {
                return $bad;
            }
            $entries[] = ['rel' => $name, 'size' => $usize, 'method' => $method];
        }
        if ($p !== $cdOff + $cdSize) {
            return $bad;
        }
        if (!isset($seen['index.html'])) {
            return $bad;
        }
        return ['ok' => true, 'entries' => $entries];
    } catch (Throwable $e) {
        return $bad;
    }
}

/** 暂存单文件写入（同目录临时文件 + 0644 + rename，落盘后核对 sha256） */
function nest_upd_stage_write_one($baseStage, $rel, $bytes)
{
    try {
        $dest = rtrim($baseStage, '/\\') . '/' . $rel;
        $dir = dirname($dest);
        if (!is_dir($dir)) {
            @mkdir($dir, 0750, true);
        }
        if (!is_dir($dir)) {
            return false;
        }
        $tmp = $dest . '.tmp-' . bin2hex(random_bytes(6));
        $n = @file_put_contents($tmp, $bytes, LOCK_EX);
        if ($n === false || $n !== strlen($bytes)) {
            @unlink($tmp);
            return false;
        }
        @chmod($tmp, 0644);
        if (!@rename($tmp, $dest)) {
            @unlink($tmp);
            return false;
        }
        $written = @hash_file('sha256', $dest);
        $want = hash('sha256', $bytes);
        return is_string($written) && $written === $want;
    } catch (Throwable $e) {
        return false;
    }
}

/**
 * 按门卫返回的条目清单逐文件取字节写入暂存目录（严禁整体解压）：
 * 优先 ZipArchive::getFromName；不存在时走 PharData 扩展的 phar:// 包装逐文件读取；
 * 每次核对字节长度与 Central Directory 声明一致。
 */
function nest_upd_extract_zip_to_staging($zipPath, $stageDir, array $entries)
{
    $bad = ['ok' => false, 'code' => 'zip_unsupported'];
    $perm = ['ok' => false, 'code' => 'perm_denied'];
    try {
        if (!is_string($zipPath) || $zipPath === '' || !is_string($stageDir) || $stageDir === '') {
            return $bad;
        }
        foreach ($entries as $entry) {
            if (!is_array($entry) || !isset($entry['rel']) || !isset($entry['size']) || !nest_upd_is_allowed_overwrite_path($entry['rel'])) {
                return $bad;
            }
        }
        $baseStage = rtrim($stageDir, '/\\');
        $shaMap = [];
        if (class_exists('ZipArchive')) {
            $za = new ZipArchive();
            if ($za->open($zipPath) !== true) {
                return $bad;
            }
            try {
                foreach ($entries as $entry) {
                    $rel = (string)$entry['rel'];
                    $bytes = $za->getFromName($rel);
                    if (!is_string($bytes) || strlen($bytes) !== (int)$entry['size']) {
                        return $bad;
                    }
                    if (!nest_upd_stage_write_one($baseStage, $rel, $bytes)) {
                        return $perm;
                    }
                    $shaMap[$rel] = hash('sha256', $bytes);
                }
            } finally {
                $za->close();
            }
            return ['ok' => true, 'files' => $shaMap];
        }
        if (!class_exists('PharData')) {
            return $bad;
        }
        $zp = realpath($zipPath);
        if ($zp === false) {
            return $bad;
        }
        $prefix = 'phar://' . str_replace('\\', '/', $zp) . '/';
        foreach ($entries as $entry) {
            $rel = (string)$entry['rel'];
            $bytes = @file_get_contents($prefix . $rel);
            if (!is_string($bytes) || strlen($bytes) !== (int)$entry['size']) {
                return $bad;
            }
            if (!nest_upd_stage_write_one($baseStage, $rel, $bytes)) {
                return $perm;
            }
            $shaMap[$rel] = hash('sha256', $bytes);
        }
        return ['ok' => true, 'files' => $shaMap];
    } catch (Throwable $e) {
        return $bad;
    }
}

/* =========================================================
   原子写与互斥锁
   ========================================================= */

/** 原子写文件：同目录临时文件 + LOCK_EX + chmod 0644 + rename；php 目标补 opcache 失效 */
function nest_upd_atomic_write($target, $bytes)
{
    if (!is_string($target) || $target === '' || !is_string($bytes)) {
        return false;
    }
    try {
        $dir = dirname($target);
        if (is_link($dir) || is_link($target)) {
            return false;
        }
        if (!is_dir($dir)) {
            @mkdir($dir, 0755, true);
        }
        if (!is_dir($dir)) {
            return false;
        }
        $tmp = $target . '.nest-upd-tmp-' . bin2hex(random_bytes(6));
        $n = @file_put_contents($tmp, $bytes, LOCK_EX);
        if ($n === false || $n !== strlen($bytes)) {
            @unlink($tmp);
            return false;
        }
        @chmod($tmp, 0644);
        if (!@rename($tmp, $target)) {
            @unlink($tmp);
            return false;
        }
        if (substr($target, -4) === '.php' && function_exists('opcache_invalidate')) {
            @opcache_invalidate($target, true);
        }
        return true;
    } catch (Throwable $e) {
        return false;
    }
}

/** 获取更新互斥锁（非阻塞 flock）；成功返回文件句柄，占用返回 false */
function nest_upd_acquire_lock($siteRoot)
{
    try {
        if (!is_string($siteRoot) || $siteRoot === '') {
            return false;
        }
        $dir = rtrim($siteRoot, '/\\') . '/data/update';
        if (!is_dir($dir)) {
            @mkdir($dir, 0750, true);
        }
        if (!is_dir($dir)) {
            return false;
        }
        $fp = @fopen($dir . '/run.lock', 'c');
        if (!$fp) {
            return false;
        }
        if (!@flock($fp, LOCK_EX | LOCK_NB)) {
            @fclose($fp);
            return false;
        }
        return $fp;
    } catch (Throwable $e) {
        return false;
    }
}

/** 释放互斥锁（只解锁与关闭句柄，绝不删除 lock 文件） */
function nest_upd_release_lock($lockFp)
{
    if (is_resource($lockFp)) {
        @flock($lockFp, LOCK_UN);
        @fclose($lockFp);
    }
}

/* =========================================================
   状态文件 state.json
   ========================================================= */

function nest_upd_state_path($siteRoot)
{
    return rtrim((string)$siteRoot, '/\\') . '/' . NEST_UPD_STATE_REL;
}

/** 读取并校验 state.json；任何字段缺失或格式不符一律视同无有效状态返回 null */
function nest_upd_read_state($siteRoot)
{
    try {
        if (!is_string($siteRoot) || $siteRoot === '') {
            return null;
        }
        $path = nest_upd_state_path($siteRoot);
        if (!is_file($path) || !is_readable($path)) {
            return null;
        }
        $raw = @file_get_contents($path);
        if (!is_string($raw) || $raw === '') {
            return null;
        }
        $state = json_decode($raw, true);
        if (!is_array($state)) {
            return null;
        }
        if (!isset($state['id']) || !is_string($state['id']) || preg_match('/^[0-9a-f]{12}$/', $state['id']) !== 1) {
            return null;
        }
        if (!isset($state['status']) || !is_string($state['status']) || !in_array($state['status'], ['prepared', 'applied', 'rolled_back'], true)) {
            return null;
        }
        foreach (['files', 'existed_map', 'backup_sha', 'before_sha', 'baseline', 'delete'] as $k) {
            if (!isset($state[$k]) || !is_array($state[$k])) {
                return null;
            }
        }
        return $state;
    } catch (Throwable $e) {
        return null;
    }
}

/** 原子写 state.json（同目录临时文件 + rename，仅存哈希指纹与布尔，不存密钥明文与绝对路径） */
function nest_upd_write_state($siteRoot, array $state)
{
    try {
        if (!is_string($siteRoot) || $siteRoot === '') {
            return false;
        }
        if (!isset($state['id']) || !is_string($state['id']) || preg_match('/^[0-9a-f]{12}$/', $state['id']) !== 1) {
            return false;
        }
        $path = nest_upd_state_path($siteRoot);
        $dir = dirname($path);
        if (!is_dir($dir)) {
            @mkdir($dir, 0750, true);
        }
        if (!is_dir($dir) || !is_writable($dir)) {
            return false;
        }
        $json = json_encode($state, JSON_UNESCAPED_SLASHES);
        if (!is_string($json)) {
            return false;
        }
        $tmp = $path . '.tmp-' . bin2hex(random_bytes(6));
        $n = @file_put_contents($tmp, $json, LOCK_EX);
        if ($n === false || $n !== strlen($json)) {
            @unlink($tmp);
            return false;
        }
        @chmod($tmp, 0640);
        if (!@rename($tmp, $path)) {
            @unlink($tmp);
            return false;
        }
        return true;
    } catch (Throwable $e) {
        return false;
    }
}

/* =========================================================
   健康基线、内部健康检查与内部解密探针
   ========================================================= */

/** 仅内存中取服务器密钥（不调用会终止脚本的密钥函数） */
function nest_upd_secret_material()
{
    $sr = nest_app_secret_or_null();
    if (!is_array($sr) || empty($sr['ok']) || !isset($sr['secret']) || !is_string($sr['secret']) || $sr['secret'] === '') {
        return null;
    }
    return $sr['secret'];
}

/** 按 v1: 字节格式做 AES-256-GCM 解密探针（失败返回 false，不输出不抛错） */
function nest_upd_probe_decrypt($stored, $secret)
{
    try {
        if (!is_string($stored) || $stored === '' || !is_string($secret) || $secret === '') {
            return false;
        }
        if (strncmp($stored, 'v1:', 3) !== 0) {
            return false;
        }
        $bin = base64_decode(substr($stored, 3), true);
        if ($bin === false || strlen($bin) < 28) {
            return false;
        }
        $iv = substr($bin, 0, 12);
        $tag = substr($bin, 12, 16);
        $cipher = substr($bin, 28);
        $key = hash('sha256', $secret, true);
        return @openssl_decrypt($cipher, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    } catch (Throwable $e) {
        return false;
    }
}

/** 实时读取配置候选文件哈希（按候选索引聚合，防 NEST_CONFIG 路径差异影响指纹） */
function nest_upd_config_fingerprint()
{
    try {
        $map = [];
        $cands = function_exists('nest_config_candidates') ? nest_config_candidates() : [];
        if (is_array($cands)) {
            foreach ($cands as $idx => $p) {
                if (is_string($p) && $p !== '' && is_file($p)) {
                    $h = @hash_file('sha256', $p);
                    if (is_string($h)) {
                        $map[(string)$idx] = $h;
                    }
                }
            }
        }
        if (count($map) === 0) {
            $map = ['none' => true];
        }
        $enc = json_encode($map);
        return hash('sha256', is_string($enc) ? $enc : '');
    } catch (Throwable $e) {
        return '';
    }
}

/** 当前安装残留三件套布尔状态 */
function nest_upd_install_state_now($siteRoot)
{
    $root = rtrim((string)$siteRoot, '/\\');
    return [
        'lock' => file_exists($root . '/install.lock'),
        'dir' => is_dir($root . '/install'),
        'token' => file_exists($root . '/install.token'),
    ];
}

/**
 * 采集健康基线：配置指纹、密钥指纹、加密记录样本明文哈希、通知密钥样本哈希与安装残留布尔。
 * 只存哈希与布尔，不含密钥明文与绝对路径。
 */
function nest_upd_collect_baseline($pdo, $siteRoot)
{
    $secret = nest_upd_secret_material();
    $configFp = nest_upd_config_fingerprint();
    $secretFp = $secret !== null ? hash('sha256', $secret) : '';
    $sample = null;
    try {
        $stmt = $pdo->query("SELECT id, api_key_enc FROM records WHERE api_key_enc <> '' LIMIT 1");
        $row = $stmt ? $stmt->fetch(PDO::FETCH_ASSOC) : false;
        if (is_array($row)) {
            $enc = isset($row['api_key_enc']) ? (string)$row['api_key_enc'] : '';
            $rid = isset($row['id']) ? (string)$row['id'] : '';
            $dec = $secret !== null ? nest_upd_probe_decrypt($enc, $secret) : false;
            if (is_string($dec)) {
                $sample = ['id' => $rid, 'plain_sha' => hash('sha256', $dec), 'broken' => false];
            } else {
                $sample = ['id' => $rid, 'plain_sha' => null, 'broken' => true];
            }
        }
    } catch (Throwable $e) {
        $sample = null;
    }
    $notifySampleSha = null;
    try {
        $stmt2 = $pdo->prepare("SELECT v FROM app_state WHERE k = ?");
        $stmt2->execute(['notify.secrets']);
        $row2 = $stmt2->fetch(PDO::FETCH_ASSOC);
        if (is_array($row2) && isset($row2['v']) && is_string($row2['v']) && strncmp($row2['v'], 'v1:', 3) === 0) {
            $dec2 = $secret !== null ? nest_upd_probe_decrypt($row2['v'], $secret) : false;
            $notifySampleSha = is_string($dec2) ? hash('sha256', $dec2) : false;
        }
    } catch (Throwable $e) {
        $notifySampleSha = null;
    }
    return [
        'config_fp' => $configFp,
        'secret_fp' => $secretFp,
        'sample' => $sample,
        'notify_sample_sha' => $notifySampleSha,
        'install_state' => nest_upd_install_state_now($siteRoot),
    ];
}

/**
 * 内部健康检查（固定英文代号，不含路径与密钥）：
 * config / secret / sample / db / install_state / index_html / file_hashes。
 */
function nest_upd_run_health_check($pdo, $siteRoot, array $state, array $expectSha)
{
    $failed = [];
    try {
        $baseline = isset($state['baseline']) && is_array($state['baseline']) ? $state['baseline'] : [];
        $baseFp = isset($baseline['config_fp']) && is_string($baseline['config_fp']) ? $baseline['config_fp'] : '';
        $nowFp = nest_upd_config_fingerprint();
        if ($baseFp === '' || $nowFp === '' || $nowFp !== $baseFp) {
            $failed[] = 'config';
        }
        $s = nest_upd_secret_material();
        $baseSecretFp = isset($baseline['secret_fp']) && is_string($baseline['secret_fp']) ? $baseline['secret_fp'] : '';
        if ($s === null || $baseSecretFp === '' || hash('sha256', $s) !== $baseSecretFp) {
            $failed[] = 'secret';
        }
        $sample = isset($baseline['sample']) && is_array($baseline['sample']) ? $baseline['sample'] : null;
        if (is_array($sample) && isset($sample['plain_sha']) && is_string($sample['plain_sha']) && $sample['plain_sha'] !== '') {
            $sampleOk = false;
            try {
                if ($s !== null && isset($sample['id'])) {
                    $stmt = $pdo->prepare('SELECT api_key_enc FROM records WHERE id = ?');
                    $stmt->execute([(string)$sample['id']]);
                    $row = $stmt->fetch(PDO::FETCH_ASSOC);
                    if (is_array($row) && isset($row['api_key_enc'])) {
                        $dec = nest_upd_probe_decrypt((string)$row['api_key_enc'], $s);
                        if (is_string($dec) && hash('sha256', $dec) === $sample['plain_sha']) {
                            $sampleOk = true;
                        }
                    }
                }
            } catch (Throwable $e) {
                $sampleOk = false;
            }
            if (!$sampleOk) {
                $failed[] = 'sample';
            }
        }
        try {
            $q = $pdo->query('SELECT 1 FROM users LIMIT 1');
            if ($q === false) {
                $failed[] = 'db';
            }
        } catch (Throwable $e) {
            $failed[] = 'db';
        }
        $baseInst = isset($baseline['install_state']) && is_array($baseline['install_state']) ? $baseline['install_state'] : null;
        $nowInst = nest_upd_install_state_now($siteRoot);
        if (!is_array($baseInst)
            || !array_key_exists('lock', $baseInst)
            || !array_key_exists('dir', $baseInst)
            || !array_key_exists('token', $baseInst)
            || (bool)$baseInst['lock'] !== $nowInst['lock']
            || (bool)$baseInst['dir'] !== $nowInst['dir']
            || (bool)$baseInst['token'] !== $nowInst['token']) {
            $failed[] = 'install_state';
        } elseif ($nowInst['lock'] && ($nowInst['dir'] || $nowInst['token'])) {
            $failed[] = 'install_state';
        }
        $html = @file_get_contents(rtrim((string)$siteRoot, '/\\') . '/index.html');
        if (!is_string($html) || $html === '' || strpos($html, '<html') === false) {
            $failed[] = 'index_html';
        }
        foreach ($expectSha as $rel => $exp) {
            if (!is_string($rel) || !nest_upd_is_allowed_overwrite_path($rel)) {
                $failed[] = 'file_hashes';
                continue;
            }
            $target = rtrim((string)$siteRoot, '/\\') . '/' . $rel;
            if ($exp === null) {
                if (file_exists($target)) {
                    $failed[] = 'file_hashes';
                }
                continue;
            }
            if (!is_string($exp) || $exp === '' || !is_file($target) || is_link($target)) {
                $failed[] = 'file_hashes';
                continue;
            }
            $h = @hash_file('sha256', $target);
            if (!is_string($h) || $h !== $exp) {
                $failed[] = 'file_hashes';
            }
        }
        if (count($failed) === 0) {
            return ['ok' => true, 'failed' => []];
        }
        return ['ok' => false, 'failed' => array_values(array_unique($failed))];
    } catch (Throwable $e) {
        $failed[] = 'internal';
        return ['ok' => false, 'failed' => array_values(array_unique($failed))];
    }
}

/* =========================================================
   内部目录清理工具
   ========================================================= */

/** 递归清空目录内容（符号链接只删链接本身，不跟随） */
function nest_upd_rm_contents($dir)
{
    $ok = true;
    $items = @scandir($dir);
    if (!is_array($items)) {
        return false;
    }
    foreach ($items as $it) {
        if ($it === '.' || $it === '..') {
            continue;
        }
        $p = rtrim($dir, '/\\') . DIRECTORY_SEPARATOR . $it;
        if (is_link($p)) {
            if (!@unlink($p)) {
                $ok = false;
            }
            continue;
        }
        if (is_dir($p)) {
            if (!nest_upd_rm_contents($p)) {
                $ok = false;
            }
            if (!@rmdir($p)) {
                $ok = false;
            }
            continue;
        }
        if (!@unlink($p)) {
            $ok = false;
        }
    }
    return $ok;
}

/**
 * 安全递归删除内部目录：仅删除 $allowedBaseDir 的直接子目录且目录名匹配 $patternRegex，
 * 拒绝符号链接与越界路径。目录不存在视同已删返回 true。
 */
function nest_upd_remove_dir_tree($dirAbs, $allowedBaseDir, $patternRegex)
{
    try {
        if (!is_string($dirAbs) || $dirAbs === '' || !is_string($allowedBaseDir) || $allowedBaseDir === '' || !is_string($patternRegex) || $patternRegex === '') {
            return false;
        }
        $base = rtrim($dirAbs, '/\\');
        if (preg_match($patternRegex, basename($base)) !== 1) {
            return false;
        }
        $baseReal = realpath($allowedBaseDir);
        $real = realpath($dirAbs);
        if ($baseReal === false || $real === false) {
            return true;
        }
        if (is_link($dirAbs) || !is_dir($real)) {
            return false;
        }
        $baseNorm = rtrim(str_replace('\\', '/', $baseReal), '/');
        $parentNorm = rtrim(str_replace('\\', '/', dirname($real)), '/');
        if ($baseNorm === '' || $parentNorm === '' || $baseNorm !== $parentNorm) {
            return false;
        }
        $ok = nest_upd_rm_contents($real);
        if (!@rmdir($real)) {
            return false;
        }
        return $ok;
    } catch (Throwable $e) {
        return false;
    }
}

/** 清理 $upDir 下除当前 id 以外的历史 stage-<12hex> 目录 */
function nest_upd_cleanup_old_stages($upDir, $keepId)
{
    try {
        $items = @scandir($upDir);
        if (!is_array($items)) {
            return;
        }
        foreach ($items as $it) {
            if ($it === '.' || $it === '..' || preg_match('/^stage-[0-9a-f]{12}$/', $it) !== 1) {
                continue;
            }
            if ($it === 'stage-' . $keepId) {
                continue;
            }
            $p = rtrim($upDir, '/\\') . DIRECTORY_SEPARATOR . $it;
            if (is_dir($p) && !is_link($p)) {
                nest_upd_remove_dir_tree($p, $upDir, '/^stage-[0-9a-f]{12}$/');
            }
        }
    } catch (Throwable $e) {
        /* 清理失败不阻断业务 */
    }
}

/** 清理 backup-<12hex>：强制保留 backup-$keepId，再按修改时间倒序补足到 NEST_UPD_BACKUP_KEEP 份 */
function nest_upd_cleanup_old_backups($upDir, $keepId)
{
    try {
        $items = @scandir($upDir);
        if (!is_array($items)) {
            return;
        }
        $dirs = [];
        foreach ($items as $it) {
            if ($it === '.' || $it === '..' || preg_match('/^backup-[0-9a-f]{12}$/', $it) !== 1) {
                continue;
            }
            $p = rtrim($upDir, '/\\') . DIRECTORY_SEPARATOR . $it;
            if (is_dir($p) && !is_link($p)) {
                $mt = @filemtime($p);
                $dirs[] = ['name' => $it, 'mtime' => is_int($mt) ? $mt : 0];
            }
        }
        usort($dirs, function ($a, $b) {
            if ($a['mtime'] === $b['mtime']) {
                return strcmp($b['name'], $a['name']);
            }
            return $b['mtime'] <=> $a['mtime'];
        });
        $keep = ['backup-' . $keepId];
        foreach ($dirs as $d) {
            if (count($keep) >= NEST_UPD_BACKUP_KEEP) {
                break;
            }
            if (!in_array($d['name'], $keep, true)) {
                $keep[] = $d['name'];
            }
        }
        foreach ($dirs as $d) {
            if (in_array($d['name'], $keep, true)) {
                continue;
            }
            nest_upd_remove_dir_tree(rtrim($upDir, '/\\') . DIRECTORY_SEPARATOR . $d['name'], $upDir, '/^backup-[0-9a-f]{12}$/');
        }
    } catch (Throwable $e) {
        /* 清理失败不阻断业务 */
    }
}

/* =========================================================
   编排 1：prepare（实时拉清单验签 → 下载核对 → 门卫 → 暂存与备份）
   ========================================================= */

function nest_upd_prepare($siteRoot, array $cfg, PDO $pdo)
{
    $zipTmpPath = '';
    $stageDir = '';
    $backupDir = '';
    $upDir = '';
    $zipCreated = false;
    try {
        if (!is_string($siteRoot) || $siteRoot === '') {
            return ['ok' => false, 'code' => 'preflight_failed'];
        }
        if (nest_upd_is_docker()) {
            return ['ok' => false, 'code' => 'docker_update_disabled'];
        }
        if (!function_exists('sodium_crypto_sign_verify_detached')) {
            return ['ok' => false, 'code' => 'sodium_missing'];
        }
        $src = nest_upd_source_urls($cfg);
        if (empty($src['ok'])) {
            return ['ok' => false, 'code' => 'update_source_invalid'];
        }
        if (empty($src['urls'])) {
            return ['ok' => false, 'code' => 'update_source_unconfigured'];
        }
        $allowHttp = !empty($cfg['allow_private_fetch']);
        $f = nest_upd_fetch_manifest($src['urls'], $allowHttp);
        if (empty($f['ok'])) {
            $fc = isset($f['code']) && is_string($f['code']) ? $f['code'] : 'update_fetch_failed';
            if (!in_array($fc, ['bad_manifest', 'bad_signature', 'sodium_missing', 'update_fetch_failed'], true)) {
                $fc = 'update_fetch_failed';
            }
            return ['ok' => false, 'code' => $fc];
        }
        $m = isset($f['manifest']) && is_array($f['manifest']) ? $f['manifest'] : null;
        if (!is_array($m)
            || !isset($m['version'], $m['package_url'], $m['sha256'], $m['size'], $m['delete'])
            || !is_string($m['version']) || !is_string($m['package_url']) || !is_string($m['sha256'])
            || !is_int($m['size']) || !is_array($m['delete'])) {
            return ['ok' => false, 'code' => 'bad_manifest'];
        }
        nest_upd_write_cache($siteRoot, $m);
        $curVer = nest_upd_current_version($siteRoot);
        if ($curVer === '' || preg_match('/^V\d+\.\d+$/', $curVer) !== 1) {
            return ['ok' => false, 'code' => 'preflight_failed'];
        }
        if (!nest_upd_is_newer_version($m['version'], $curVer)) {
            return ['ok' => false, 'code' => 'downgrade_rejected'];
        }
        if (nest_upd_secret_material() === null) {
            return ['ok' => false, 'code' => 'preflight_failed'];
        }
        if (!nest_upd_is_valid_source_url($m['package_url'], $allowHttp)) {
            return ['ok' => false, 'code' => 'bad_manifest'];
        }
        $upDir = rtrim($siteRoot, '/\\') . '/data/update';
        if (!is_dir($upDir)) {
            @mkdir($upDir, 0750, true);
        }
        if (!is_dir($upDir) || !is_writable($upDir) || !is_writable($siteRoot)) {
            return ['ok' => false, 'code' => 'perm_denied'];
        }
        $pkgUrls = nest_upd_package_fallback_urls($m['package_url'], $allowHttp);
        if (empty($pkgUrls)) {
            return ['ok' => false, 'code' => 'bad_manifest'];
        }
        $pkgDl = nest_upd_fetch_package_bytes($pkgUrls, (int)$m['size'], $m['sha256'], $allowHttp, 45);
        if (empty($pkgDl['ok']) || !isset($pkgDl['body']) || !is_string($pkgDl['body'])) {
            $pc = isset($pkgDl['code']) && ($pkgDl['code'] === 'bad_hash' || $pkgDl['code'] === 'package_fetch_failed') ? $pkgDl['code'] : 'package_fetch_failed';
            return ['ok' => false, 'code' => $pc];
        }
        $zipBody = $pkgDl['body'];
        /* 生成不冲突的 12 位 hex id */
        $id = '';
        for ($try = 0; $try < 20; $try++) {
            $cand = bin2hex(random_bytes(6));
            if (!file_exists($upDir . '/stage-' . $cand) && !file_exists($upDir . '/backup-' . $cand)) {
                $id = $cand;
                break;
            }
        }
        if ($id === '') {
            return ['ok' => false, 'code' => 'perm_denied'];
        }
        $zipTmpPath = $upDir . '/pkg-' . $id . '.zip';
        $ztmp = $zipTmpPath . '.tmp-' . bin2hex(random_bytes(6));
        $wn = @file_put_contents($ztmp, $zipBody, LOCK_EX);
        if ($wn === false || $wn !== strlen($zipBody)) {
            @unlink($ztmp);
            return ['ok' => false, 'code' => 'perm_denied'];
        }
        if (!@rename($ztmp, $zipTmpPath)) {
            @unlink($ztmp);
            return ['ok' => false, 'code' => 'perm_denied'];
        }
        $zipCreated = true;
        /* 包门卫与集合检查 */
        $insp = nest_upd_inspect_zip($zipTmpPath);
        if (empty($insp['ok']) || !isset($insp['entries']) || !is_array($insp['entries'])) {
            @unlink($zipTmpPath);
            return ['ok' => false, 'code' => 'zip_unsupported'];
        }
        $entries = $insp['entries'];
        $entryRels = [];
        foreach ($entries as $ent) {
            $entryRels[] = (string)$ent['rel'];
        }
        if (!nest_upd_validate_delete_list($m['delete'])) {
            @unlink($zipTmpPath);
            return ['ok' => false, 'code' => 'bad_manifest'];
        }
        $deleteList = array_values($m['delete']);
        $overlap = array_intersect($entryRels, $deleteList);
        if (count($overlap) > 0) {
            @unlink($zipTmpPath);
            return ['ok' => false, 'code' => 'zip_unsupported'];
        }
        /* 目标与权限预检 */
        $targetRels = array_values(array_unique(array_merge($entryRels, $deleteList)));
        foreach ($targetRels as $rel) {
            if (!nest_upd_is_safe_target($siteRoot, $rel)) {
                @unlink($zipTmpPath);
                return ['ok' => false, 'code' => 'preflight_failed'];
            }
            $t = rtrim($siteRoot, '/\\') . '/' . $rel;
            if (file_exists($t) && !is_writable($t)) {
                @unlink($zipTmpPath);
                return ['ok' => false, 'code' => 'perm_denied'];
            }
            $anc = dirname($t);
            while ($anc !== '' && $anc !== '.' && !file_exists($anc)) {
                $parent = dirname($anc);
                if ($parent === $anc) {
                    break;
                }
                $anc = $parent;
            }
            if (is_dir($anc) && !is_writable($anc)) {
                @unlink($zipTmpPath);
                return ['ok' => false, 'code' => 'perm_denied'];
            }
        }
        /* 按白名单清单解压到暂存 */
        $stageDir = $upDir . '/stage-' . $id;
        if (!is_dir($stageDir)) {
            @mkdir($stageDir, 0750, true);
        }
        if (!is_dir($stageDir)) {
            @unlink($zipTmpPath);
            return ['ok' => false, 'code' => 'perm_denied'];
        }
        $ext = nest_upd_extract_zip_to_staging($zipTmpPath, $stageDir, $entries);
        if (empty($ext['ok']) || !isset($ext['files']) || !is_array($ext['files'])) {
            $ec = isset($ext['code']) && is_string($ext['code']) ? $ext['code'] : 'perm_denied';
            if ($ec !== 'zip_unsupported' && $ec !== 'perm_denied') {
                $ec = 'perm_denied';
            }
            @unlink($zipTmpPath);
            nest_upd_remove_dir_tree($stageDir, $upDir, '/^stage-[0-9a-f]{12}$/');
            return ['ok' => false, 'code' => $ec];
        }
        $filesSha = $ext['files'];
        /* 松散备份将被覆盖与删除的原文件到 backup-<id> */
        $backupDir = $upDir . '/backup-' . $id;
        if (!is_dir($backupDir)) {
            @mkdir($backupDir, 0750, true);
        }
        if (!is_dir($backupDir)) {
            @unlink($zipTmpPath);
            nest_upd_remove_dir_tree($stageDir, $upDir, '/^stage-[0-9a-f]{12}$/');
            return ['ok' => false, 'code' => 'perm_denied'];
        }
        $existedMap = [];
        $beforeSha = [];
        $backupSha = [];
        $bkFailCode = '';
        foreach ($targetRels as $rel) {
            if (!nest_upd_is_allowed_overwrite_path($rel)) {
                $bkFailCode = 'zip_unsupported';
                break;
            }
            $t = rtrim($siteRoot, '/\\') . '/' . $rel;
            if (is_file($t) && !is_link($t)) {
                $origBytes = @file_get_contents($t);
                if (!is_string($origBytes)) {
                    $bkFailCode = 'preflight_failed';
                    break;
                }
                $origSha = hash('sha256', $origBytes);
                $bPath = $backupDir . '/' . $rel;
                $bDir = dirname($bPath);
                if (!is_dir($bDir)) {
                    @mkdir($bDir, 0750, true);
                }
                if (!is_dir($bDir) || !nest_upd_atomic_write($bPath, $origBytes)) {
                    $bkFailCode = 'perm_denied';
                    break;
                }
                $bSha = @hash_file('sha256', $bPath);
                if (!is_string($bSha) || $bSha !== $origSha) {
                    $bkFailCode = 'perm_denied';
                    break;
                }
                $existedMap[$rel] = true;
                $beforeSha[$rel] = $origSha;
                $backupSha[$rel] = $origSha;
            } else {
                $existedMap[$rel] = false;
                $beforeSha[$rel] = null;
            }
        }
        if ($bkFailCode !== '') {
            @unlink($zipTmpPath);
            nest_upd_remove_dir_tree($stageDir, $upDir, '/^stage-[0-9a-f]{12}$/');
            nest_upd_remove_dir_tree($backupDir, $upDir, '/^backup-[0-9a-f]{12}$/');
            return ['ok' => false, 'code' => $bkFailCode];
        }
        /* 删除 zip 本体 */
        @unlink($zipTmpPath);
        $zipCreated = false;
        /* 采集健康基线（此刻站点业务文件尚未改动） */
        $baseline = nest_upd_collect_baseline($pdo, $siteRoot);
        $badBaseline = false;
        if (isset($baseline['sample']) && is_array($baseline['sample']) && !empty($baseline['sample']['broken'])) {
            $badBaseline = true;
        }
        if (isset($baseline['notify_sample_sha']) && $baseline['notify_sample_sha'] === false) {
            $badBaseline = true;
        }
        if ($badBaseline) {
            nest_upd_remove_dir_tree($stageDir, $upDir, '/^stage-[0-9a-f]{12}$/');
            nest_upd_remove_dir_tree($backupDir, $upDir, '/^backup-[0-9a-f]{12}$/');
            return ['ok' => false, 'code' => 'preflight_failed'];
        }
        /* 最后一步原子写 state.json */
        $state = [
            'status' => 'prepared',
            'id' => $id,
            'from_version' => $curVer,
            'to_version' => $m['version'],
            'package_sha256' => $m['sha256'],
            'files' => $filesSha,
            'delete' => $deleteList,
            'existed_map' => $existedMap,
            'before_sha' => $beforeSha,
            'backup_sha' => $backupSha,
            'baseline' => $baseline,
            'created_at' => time(),
        ];
        if (!nest_upd_write_state($siteRoot, $state)) {
            nest_upd_remove_dir_tree($stageDir, $upDir, '/^stage-[0-9a-f]{12}$/');
            nest_upd_remove_dir_tree($backupDir, $upDir, '/^backup-[0-9a-f]{12}$/');
            return ['ok' => false, 'code' => 'perm_denied'];
        }
        /* 历史目录清理（成功后才做） */
        nest_upd_cleanup_old_stages($upDir, $id);
        nest_upd_cleanup_old_backups($upDir, $id);
        return [
            'ok' => true,
            'fromVersion' => $curVer,
            'toVersion' => $m['version'],
            'filesCount' => count($entryRels),
            'deleteCount' => count($deleteList),
        ];
    } catch (Throwable $e) {
        if (is_string($zipTmpPath) && $zipTmpPath !== '') {
            @unlink($zipTmpPath);
        }
        if (is_string($stageDir) && $stageDir !== '' && $upDir !== '') {
            nest_upd_remove_dir_tree($stageDir, $upDir, '/^stage-[0-9a-f]{12}$/');
        }
        if (is_string($backupDir) && $backupDir !== '' && $upDir !== '') {
            nest_upd_remove_dir_tree($backupDir, $upDir, '/^backup-[0-9a-f]{12}$/');
        }
        return ['ok' => false, 'code' => 'update_error'];
    }
}

/* =========================================================
   回滚辅助与编排 2 / 3：apply / rollback
   ========================================================= */

/** 校验备份目录存在且全部 existed=true 项的备份文件哈希与 state.backup_sha 一致 */
function nest_upd_backup_intact($siteRoot, array $state)
{
    try {
        if (!isset($state['id']) || !is_string($state['id']) || preg_match('/^[0-9a-f]{12}$/', $state['id']) !== 1) {
            return false;
        }
        $backupDir = rtrim((string)$siteRoot, '/\\') . '/data/update/backup-' . $state['id'];
        if (!is_dir($backupDir) || is_link($backupDir)) {
            return false;
        }
        $existed = isset($state['existed_map']) && is_array($state['existed_map']) ? $state['existed_map'] : [];
        $backupSha = isset($state['backup_sha']) && is_array($state['backup_sha']) ? $state['backup_sha'] : [];
        foreach ($existed as $rel => $has) {
            if (!is_string($rel) || !nest_upd_is_allowed_overwrite_path($rel)) {
                return false;
            }
            if ($has !== true) {
                continue;
            }
            if (!isset($backupSha[$rel]) || !is_string($backupSha[$rel]) || $backupSha[$rel] === '') {
                return false;
            }
            $bp = $backupDir . '/' . $rel;
            if (!is_file($bp) || is_link($bp)) {
                return false;
            }
            $h = @hash_file('sha256', $bp);
            if (!is_string($h) || $h !== $backupSha[$rel]) {
                return false;
            }
        }
        return true;
    } catch (Throwable $e) {
        return false;
    }
}

/**
 * 从备份恢复站点文件（不做锁、不改 state.json）：
 * 先恢复 existed=true 的原文件（逐项校验备份哈希，不符跳过不覆盖），
 * 再删除 existed=false 的新增文件（尽力恢复最大化减少损失）。
 */
function nest_upd_restore_from_backup($siteRoot, array $state)
{
    try {
        if (!isset($state['id']) || !is_string($state['id']) || preg_match('/^[0-9a-f]{12}$/', $state['id']) !== 1) {
            return ['ok' => false];
        }
        $root = rtrim((string)$siteRoot, '/\\');
        $backupDir = $root . '/data/update/backup-' . $state['id'];
        $existed = isset($state['existed_map']) && is_array($state['existed_map']) ? $state['existed_map'] : [];
        $backupSha = isset($state['backup_sha']) && is_array($state['backup_sha']) ? $state['backup_sha'] : [];
        $restoreRels = [];
        $removeRels = [];
        $allOk = true;
        foreach ($existed as $rel => $has) {
            if (!is_string($rel) || !nest_upd_is_allowed_overwrite_path($rel)) {
                $allOk = false;
                continue;
            }
            if ($has === true) {
                $restoreRels[] = $rel;
            } else {
                $removeRels[] = $rel;
            }
        }
        sort($restoreRels, SORT_STRING);
        sort($removeRels, SORT_STRING);
        foreach ($restoreRels as $rel) {
            $want = isset($backupSha[$rel]) && is_string($backupSha[$rel]) ? $backupSha[$rel] : '';
            $bp = $backupDir . '/' . $rel;
            if ($want === '' || !is_file($bp) || is_link($bp)) {
                $allOk = false;
                continue;
            }
            $got = @hash_file('sha256', $bp);
            if (!is_string($got) || $got !== $want) {
                $allOk = false;
                continue;
            }
            $bytes = @file_get_contents($bp);
            if (!is_string($bytes)) {
                $allOk = false;
                continue;
            }
            if (!nest_upd_atomic_write($root . '/' . $rel, $bytes)) {
                $allOk = false;
            }
        }
        foreach ($removeRels as $rel) {
            $t = $root . '/' . $rel;
            if (file_exists($t)) {
                if (is_file($t) && !is_link($t)) {
                    if (!@unlink($t)) {
                        $allOk = false;
                    }
                } else {
                    $allOk = false;
                }
            }
        }
        return ['ok' => $allOk];
    } catch (Throwable $e) {
        return ['ok' => false];
    }
}

/** 构造回滚后期望的站点文件哈希映射（原有文件按备份哈希，新增文件为 null 表示应不存在） */
function nest_upd_expect_after_rollback(array $state)
{
    $expect = [];
    $existed = isset($state['existed_map']) && is_array($state['existed_map']) ? $state['existed_map'] : [];
    $backupSha = isset($state['backup_sha']) && is_array($state['backup_sha']) ? $state['backup_sha'] : [];
    foreach ($existed as $rel => $has) {
        if (!is_string($rel)) {
            continue;
        }
        if ($has === true) {
            $expect[$rel] = isset($backupSha[$rel]) && is_string($backupSha[$rel]) ? $backupSha[$rel] : '';
        } else {
            $expect[$rel] = null;
        }
    }
    return $expect;
}

function nest_upd_apply($siteRoot, array $cfg, PDO $pdo)
{
    try {
        if (!is_string($siteRoot) || $siteRoot === '') {
            return ['ok' => false, 'code' => 'preflight_failed'];
        }
        if (nest_upd_is_docker()) {
            return ['ok' => false, 'code' => 'docker_update_disabled'];
        }
        $state = nest_upd_read_state($siteRoot);
        if (!is_array($state) || !isset($state['status']) || $state['status'] !== 'prepared') {
            return ['ok' => false, 'code' => 'no_prepared_update'];
        }
        if (!isset($state['from_version'], $state['to_version']) || !is_string($state['from_version']) || !is_string($state['to_version'])) {
            return ['ok' => false, 'code' => 'preflight_failed'];
        }
        if (nest_upd_current_version($siteRoot) !== $state['from_version']) {
            return ['ok' => false, 'code' => 'state_mismatch'];
        }
        $root = rtrim($siteRoot, '/\\');
        $upDir = $root . '/data/update';
        $stageDir = $upDir . '/stage-' . $state['id'];
        $backupDir = $upDir . '/backup-' . $state['id'];
        if (!is_dir($stageDir) || is_link($stageDir) || !is_dir($backupDir) || is_link($backupDir)) {
            return ['ok' => false, 'code' => 'preflight_failed'];
        }
        /* 覆盖前先确认备份完好，备份损坏直接拒绝、不动站点 */
        if (!nest_upd_backup_intact($siteRoot, $state)) {
            return ['ok' => false, 'code' => 'backup_corrupt'];
        }
        /* 暂存全量 sha256 复核 */
        $files = isset($state['files']) && is_array($state['files']) ? $state['files'] : [];
        if (count($files) === 0 || !isset($files['index.html']) || !is_string($files['index.html'])) {
            return ['ok' => false, 'code' => 'preflight_failed'];
        }
        foreach ($files as $rel => $sha) {
            if (!is_string($rel) || !nest_upd_is_allowed_overwrite_path($rel) || !is_string($sha) || $sha === '') {
                return ['ok' => false, 'code' => 'bad_hash'];
            }
            $sp = $stageDir . '/' . $rel;
            if (!is_file($sp) || is_link($sp)) {
                return ['ok' => false, 'code' => 'bad_hash'];
            }
            $h = @hash_file('sha256', $sp);
            if (!is_string($h) || $h !== $sha) {
                return ['ok' => false, 'code' => 'bad_hash'];
            }
        }
        if (!nest_upd_validate_delete_list($state['delete'])) {
            return ['ok' => false, 'code' => 'bad_hash'];
        }
        $deleteList = array_values($state['delete']);
        /* 覆盖前站点现状核对（before_sha） */
        $existed = isset($state['existed_map']) && is_array($state['existed_map']) ? $state['existed_map'] : [];
        $beforeSha = isset($state['before_sha']) && is_array($state['before_sha']) ? $state['before_sha'] : [];
        if (count($existed) === 0) {
            return ['ok' => false, 'code' => 'state_mismatch'];
        }
        foreach (array_keys($files) as $rel) {
            if (!array_key_exists($rel, $existed)) {
                return ['ok' => false, 'code' => 'state_mismatch'];
            }
        }
        foreach ($deleteList as $rel) {
            if (!array_key_exists($rel, $existed)) {
                return ['ok' => false, 'code' => 'state_mismatch'];
            }
        }
        foreach ($existed as $rel => $has) {
            if (!is_string($rel) || !nest_upd_is_allowed_overwrite_path($rel) || !nest_upd_is_safe_target($siteRoot, $rel)) {
                return ['ok' => false, 'code' => 'state_mismatch'];
            }
            $t = $root . '/' . $rel;
            if ($has === true) {
                if (!isset($beforeSha[$rel]) || !is_string($beforeSha[$rel]) || $beforeSha[$rel] === '') {
                    return ['ok' => false, 'code' => 'state_mismatch'];
                }
                if (!is_file($t) || is_link($t)) {
                    return ['ok' => false, 'code' => 'state_mismatch'];
                }
                $h = @hash_file('sha256', $t);
                if (!is_string($h) || $h !== $beforeSha[$rel]) {
                    return ['ok' => false, 'code' => 'state_mismatch'];
                }
                if (!is_writable($t)) {
                    return ['ok' => false, 'code' => 'preflight_failed'];
                }
            } else {
                if (file_exists($t)) {
                    return ['ok' => false, 'code' => 'state_mismatch'];
                }
            }
        }
        /* 正式原子覆盖：assets → api → 其它非 index.html → delete → index.html 最后 */
        $bAssets = [];
        $bApi = [];
        $bOther = [];
        foreach (array_keys($files) as $rel) {
            if ($rel === 'index.html') {
                continue;
            }
            if (strpos($rel, 'assets/') === 0) {
                $bAssets[] = $rel;
            } elseif (strpos($rel, 'api/') === 0) {
                $bApi[] = $rel;
            } else {
                $bOther[] = $rel;
            }
        }
        sort($bAssets, SORT_STRING);
        sort($bApi, SORT_STRING);
        sort($bOther, SORT_STRING);
        $orderedWrites = array_merge($bAssets, $bApi, $bOther, ['index.html']);
        $writeOk = true;
        foreach ($orderedWrites as $rel) {
            $sp = $stageDir . '/' . $rel;
            $bytes = @file_get_contents($sp);
            if (!is_string($bytes)) {
                $writeOk = false;
                break;
            }
            if (!nest_upd_atomic_write($root . '/' . $rel, $bytes)) {
                $writeOk = false;
                break;
            }
        }
        if ($writeOk) {
            foreach ($deleteList as $delRel) {
                $t = $root . '/' . $delRel;
                if (is_file($t) && !is_link($t)) {
                    @unlink($t);
                    if (file_exists($t)) {
                        $writeOk = false;
                        break;
                    }
                }
            }
        }
        /* 健康检查 */
        if ($writeOk) {
            $expectAfter = $files;
            foreach ($deleteList as $d) {
                $expectAfter[$d] = null;
            }
            $hc = nest_upd_run_health_check($pdo, $siteRoot, $state, $expectAfter);
        } else {
            $hc = ['ok' => false, 'failed' => ['write_io']];
        }
        /* 健康检查通过分支 */
        if (!empty($hc['ok'])) {
            $state['status'] = 'applied';
            $state['applied_at'] = time();
            if (nest_upd_write_state($siteRoot, $state)) {
                nest_upd_remove_dir_tree($stageDir, $upDir, '/^stage-[0-9a-f]{12}$/');
                nest_upd_cleanup_old_backups($upDir, $state['id']);
                return [
                    'ok' => true,
                    'fromVersion' => $state['from_version'],
                    'toVersion' => $state['to_version'],
                    'appliedCount' => count($files),
                    'autoRolledBack' => false,
                ];
            }
        }
        /* 失败自动回滚分支 */
        nest_upd_restore_from_backup($siteRoot, $state);
        $expectRb = nest_upd_expect_after_rollback($state);
        $hcRb = nest_upd_run_health_check($pdo, $siteRoot, $state, $expectRb);
        if (!empty($hcRb['ok'])) {
            $state['status'] = 'rolled_back';
            $state['rolled_back_at'] = time();
            $state['auto_rolled_back'] = true;
            nest_upd_write_state($siteRoot, $state);
            return ['ok' => false, 'code' => 'health_failed', 'rolledBack' => true];
        }
        return ['ok' => false, 'code' => 'rollback_failed', 'rolledBack' => false];
    } catch (Throwable $e) {
        return ['ok' => false, 'code' => 'update_error'];
    }
}

function nest_upd_rollback($siteRoot, $pdo)
{
    try {
        if (!is_string($siteRoot) || $siteRoot === '') {
            return ['ok' => false, 'code' => 'preflight_failed'];
        }
        if (nest_upd_is_docker()) {
            return ['ok' => false, 'code' => 'docker_update_disabled'];
        }
        $state = nest_upd_read_state($siteRoot);
        if (!is_array($state) || !isset($state['status']) || !in_array($state['status'], ['applied', 'rolled_back', 'prepared'], true)) {
            return ['ok' => false, 'code' => 'no_prepared_update'];
        }
        /* 先全量校验备份文件完好再动手；任一不符直接拒绝、站点不动 */
        if (!nest_upd_backup_intact($siteRoot, $state)) {
            return ['ok' => false, 'code' => 'backup_corrupt'];
        }
        $prevStatus = $state['status'];
        nest_upd_restore_from_backup($siteRoot, $state);
        $expectRb = nest_upd_expect_after_rollback($state);
        $hc = nest_upd_run_health_check($pdo, $siteRoot, $state, $expectRb);
        if (empty($hc['ok'])) {
            return ['ok' => false, 'code' => 'rollback_failed'];
        }
        $state['status'] = 'rolled_back';
        $state['rolled_back_at'] = time();
        if (!nest_upd_write_state($siteRoot, $state)) {
            return ['ok' => false, 'code' => 'rollback_failed'];
        }
        return [
            'ok' => true,
            'restoredVersion' => nest_upd_current_version($siteRoot),
            'wasAlreadyRolledBack' => ($prevStatus === 'rolled_back'),
        ];
    } catch (Throwable $e) {
        return ['ok' => false, 'code' => 'update_error'];
    }
}
