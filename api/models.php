<?php
/**
 * Nest台账 · 中转站模型列表获取
 * POST {action:'fetch', id}                    使用记录中已保存的接入地址与密钥（密钥不出服务器）
 * POST {action:'fetch', endpoint, apiKey}      使用表单中填写的地址与密钥（新建记录时）
 *
 * 只读取站方挂出的目录（/models），不做模型真伪或能力测试，不消耗对话额度。
 * 地址归一化、鉴权头顺序与错误分类遵循《中转站模型列表获取-实现说明》。
 */

declare(strict_types=1);

require __DIR__ . '/bootstrap.php';

nest_start_session();
nest_require_auth();
if (nest_method() !== 'POST') {
    nest_fail('不支持的请求方法', 405);
}
nest_require_csrf();

$pdo = nest_db();
$body = nest_body();
if (($body['action'] ?? 'fetch') !== 'fetch') {
    nest_fail('未知的操作', 400);
}

function nest_models_error_message(int $status): string
{
    if ($status === 401 || $status === 403) {
        return 'Key 无效或没有权限，请检查密钥是否填错、是否已过期';
    }
    if ($status === 404) {
        return '地址可能不对（少了路径前缀？），或该站不开放模型列表接口';
    }
    if ($status === 429) {
        return '请求太频繁，请稍后再试';
    }
    if ($status >= 500) {
        return '站方服务器错误，请稍后再试';
    }
    return '该站返回了异常状态（HTTP ' . $status . '）';
}

$endpoint = '';
$apiKey = '';
$recordId = nest_str($body['id'] ?? '', 80);
if ($recordId !== '') {
    $row = nest_fetch_record($pdo, $recordId);
    if (!$row) {
        nest_fail('记录不存在', 404);
    }
    if ((string)$row['category'] !== 'relay') {
        nest_fail('仅中转站支持获取模型列表', 400);
    }
    $endpoint = (string)$row['endpoint'];
    $apiKey = nest_decrypt((string)$row['api_key_enc']);
    if ($endpoint === '') {
        nest_fail('该记录没有接入地址，请先填写', 400);
    }
    if ($apiKey === '') {
        nest_fail('该记录没有保存密钥，请先在编辑弹窗中填写密钥', 400);
    }
} else {
    $endpoint = nest_url($body['endpoint'] ?? '', 400);
    $apiKey = nest_str($body['apiKey'] ?? '', 500);
    if ($endpoint === '') {
        nest_fail('请先填写接入地址', 400);
    }
    if ($apiKey === '') {
        nest_fail('请先填写 API 密钥', 400);
    }
}

$base = nest_models_base($endpoint);
if ($base === '') {
    nest_fail('接入地址无效', 400);
}

$attempts = [
    ['protocol' => 'openai', 'headers' => ['Authorization: Bearer ' . $apiKey, 'Accept: application/json']],
    ['protocol' => 'anthropic', 'headers' => ['x-api-key: ' . $apiKey, 'anthropic-version: 2023-06-01', 'Accept: application/json']],
];

foreach ($attempts as $index => $attempt) {
    try {
        $res = nest_http_get($base . '/models', $attempt['headers'], 10, 1048576);
    } catch (Throwable $e) {
        /* 网络错误不换头重试：换了也一样 */
        nest_fail('无法连接该中转站：' . $e->getMessage() . '（请确认接入地址可访问）', 502, ['code' => 'network']);
    }
    $status = (int)$res['status'];
    if ($status === 200) {
        $json = json_decode((string)$res['body'], true);
        $models = nest_parse_models($json);
        if ($models === null) {
            nest_fail('该地址返回的不是模型列表，请检查接入地址', 422, ['code' => 'bad_format']);
        }
        nest_json([
            'ok' => true,
            'protocol' => $attempt['protocol'],
            'base' => $base,
            'models' => $models,
            'count' => count($models),
            'empty' => count($models) === 0,
            'fetchedAt' => nest_now(),
            'note' => '目录列表，未实测',
        ]);
    }
    /* 只有 401 / 403 / 404 才换 Anthropic 头再试一次 */
    if ($index === 0 && in_array($status, [401, 403, 404], true)) {
        continue;
    }
    nest_fail(nest_models_error_message($status), $status >= 500 ? 502 : 400, ['code' => 'http_' . $status]);
}

nest_fail('Key 无效或该站不开放模型列表接口（OpenAI 与 Anthropic 两种鉴权均失败）', 400, ['code' => 'auth_failed']);
