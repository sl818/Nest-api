<?php
/**
 * Nest台账 · 中转站官网图标获取
 * POST {url}  由服务端抓取页面并解析 <link rel="icon">，返回可用的图标地址。
 * 服务端代抓可规避浏览器跨域限制；仅允许公网地址，并限制大小与超时。
 */

declare(strict_types=1);

require __DIR__ . '/bootstrap.php';

nest_start_session();
nest_require_auth();
if (nest_method() !== 'POST') {
    nest_fail('不支持的请求方法', 405);
}
nest_require_csrf();

/**
 * 从 HTML 中提取图标候选，按优先级排序：rel=icon > apple-touch-icon > mask-icon
 */
function nest_icon_candidates(string $html, string $baseUrl): array
{
    $out = [];
    if (!preg_match_all('~<link\b[^>]*>~i', $html, $matches)) {
        return $out;
    }
    foreach ($matches[0] as $tag) {
        if (!preg_match('~\brel\s*=\s*["\']?([^"\'>]+)~i', $tag, $relMatch)) {
            continue;
        }
        $rel = strtolower(trim($relMatch[1]));
        if (strpos($rel, 'icon') === false) {
            continue;
        }
        if (!preg_match('~\bhref\s*=\s*["\']?([^"\'\s>]+)~i', $tag, $hrefMatch)) {
            continue;
        }
        $href = html_entity_decode(trim($hrefMatch[1]), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $abs = nest_resolve_url($baseUrl, $href);
        if ($abs === '' || !preg_match('~^https?://~i', $abs)) {
            continue;
        }
        if (strpos($rel, 'apple-touch-icon') !== false) {
            $priority = 2;
        } elseif (strpos($rel, 'mask-icon') !== false) {
            $priority = 3;
        } else {
            $priority = 1;
        }
        $out[$abs] = ['url' => $abs, 'priority' => $priority, 'source' => 'link'];
    }
    $list = array_values($out);
    usort($list, function ($a, $b) {
        return $a['priority'] <=> $b['priority'];
    });
    return $list;
}

/**
 * 从页面 HTML 提取网站名称（优先 og:site_name > application-name > apple-mobile-web-app-title > <title>）
 */
function nest_page_site_name(string $html): string
{
    $metaNames = ['', '', '']; /* 0 og:site_name / 1 application-name / 2 apple-mobile-web-app-title */
    if (preg_match_all('~<meta\b[^>]*>~i', $html, $tags)) {
        foreach ($tags[0] as $tag) {
            if (!preg_match('~\b(?:property|name|itemprop)\s*=\s*["\']?([^"\'\s>]+)~i', $tag, $keyMatch)) {
                continue;
            }
            $key = strtolower(trim((string)$keyMatch[1]));
            if ($key === 'og:site_name') {
                $rank = 0;
            } elseif ($key === 'application-name') {
                $rank = 1;
            } elseif ($key === 'apple-mobile-web-app-title') {
                $rank = 2;
            } else {
                continue;
            }
            if ($metaNames[$rank] !== '') {
                continue;
            }
            if (!preg_match('~\bcontent\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s>]+))~i', $tag, $contentMatch)) {
                continue;
            }
            $raw = '';
            if (!empty($contentMatch[1])) {
                $raw = $contentMatch[1];
            } elseif (!empty($contentMatch[2])) {
                $raw = $contentMatch[2];
            } elseif (!empty($contentMatch[3])) {
                $raw = $contentMatch[3];
            }
            $raw = trim(html_entity_decode($raw, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
            if ($raw !== '') {
                $metaNames[$rank] = $raw;
            }
        }
    }
    $candidates = [];
    foreach ($metaNames as $name) {
        if ($name !== '') {
            $candidates[] = $name;
        }
    }
    if (preg_match('~<title\b[^>]*>(.*?)</title>~is', $html, $titleMatch)) {
        $title = trim(html_entity_decode(strip_tags((string)$titleMatch[1]), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        if ($title !== '') {
            $candidates[] = $title;
        }
    }
    foreach ($candidates as $rawName) {
        $name = (string)preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $rawName);
        $name = trim((string)preg_replace('/\s+/u', ' ', $name));
        if ($name === '') {
            continue;
        }
        $name = function_exists('mb_substr') ? mb_substr($name, 0, 50, 'UTF-8') : substr($name, 0, 50);
        return trim($name);
    }
    return '';
}

function nest_icon_looks_valid(array $res): bool
{
    $ctype = strtolower((string)($res['content_type'] ?? ''));
    if (strpos($ctype, 'image/') === 0) {
        return true;
    }
    $body = (string)($res['body'] ?? '');
    if (strncmp($body, "\x00\x00\x01\x00", 4) === 0) {
        return true; // ICO
    }
    if (strncmp($body, "\x89PNG", 4) === 0) {
        return true;
    }
    if (strncmp($body, 'GIF8', 4) === 0) {
        return true;
    }
    if (strncmp($body, "\xFF\xD8\xFF", 3) === 0) {
        return true;
    }
    return stripos(substr($body, 0, 200), '<svg') !== false;
}

$body = nest_body();
$url = nest_url($body['url'] ?? '', 400);
if ($url === '') {
    nest_fail('请先填写中转站官网地址', 400);
}

$page = null;
$pageError = '';
try {
    $page = nest_http_get($url, ['Accept: text/html,application/xhtml+xml;q=0.9,*/*;q=0.5'], 8, 524288);
} catch (Throwable $e) {
    $pageError = $e->getMessage();
}

$candidates = [];
$siteName = '';
if ($page !== null && (int)$page['status'] < 400) {
    $pageHtml = (string)$page['body'];
    $candidates = nest_icon_candidates($pageHtml, (string)$page['url']);
    $siteName = nest_page_site_name($pageHtml);
}

$baseForDefault = $page !== null ? (string)$page['url'] : $url;
$parts = parse_url($baseForDefault);
$origin = '';
if ($parts && !empty($parts['scheme']) && !empty($parts['host'])) {
    $origin = $parts['scheme'] . '://' . $parts['host'] . (isset($parts['port']) ? ':' . $parts['port'] : '');
}
$default = $origin !== '' ? $origin . '/favicon.ico' : '';
if ($default !== '') {
    $candidates[] = ['url' => $default, 'priority' => 9, 'source' => 'default'];
}

foreach (array_slice($candidates, 0, 4) as $candidate) {
    try {
        $res = nest_http_get($candidate['url'], ['Accept: image/*,*/*;q=0.5'], 6, 65536);
    } catch (Throwable $e) {
        continue;
    }
    if ((int)$res['status'] === 200 && nest_icon_looks_valid($res)) {
        nest_json([
            'ok' => true,
            'iconUrl' => $candidate['url'],
            'siteName' => $siteName,
            'verified' => true,
            'source' => $candidate['source'],
        ]);
    }
}

if ($pageError !== '') {
    nest_fail('无法访问该站点：' . $pageError, 502, ['code' => 'network']);
}
if ($default !== '') {
    /* 未验证到可用图标：仍返回默认地址，前端加载失败会自动回退为首字母色块 */
    nest_json(['ok' => true, 'iconUrl' => $default, 'siteName' => $siteName, 'verified' => false, 'source' => 'default']);
}
nest_fail('未能从该站点解析出图标', 422, ['code' => 'no_icon']);
