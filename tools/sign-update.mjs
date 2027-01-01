#!/usr/bin/env node
/* =========================================================
   Nest台账 · 离线更新清单签名工具（Ed25519，零第三方依赖）
   子命令：
     keygen --out-dir <仓库外目录>
         生成 Ed25519 测试 / 正式密钥对：
           nest-update-ed25519-private.pem（0600，拒绝覆盖，禁止生成到仓库内）
           nest-update-ed25519-public.pem
         stdout 只输出 public_key_hex / private_key_path / public_key_path 三行，不打印私钥内容。

     sign --key <私钥pem> --zip <安装包/任意包文件> --version <V主.次> --package-url <包URL>
          [--delete-file <delete 数组 JSON 文件>] [--announcement-file <公告 JSON 文件>]
          [--out <update.json 输出路径>] [--allow-http]
         --allow-http 仅供本地测试假源使用（允许 http:// 包地址），正式发布禁止使用。
         输出 update.json（键序固定：schema/version/channel/package_url/sha256/size/delete/announcement/signature）。
   ========================================================= */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SCRIPT_DIR = path.dirname(SCRIPT_PATH);
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');

function die(message, code) {
  process.stderr.write('[sign-update] ' + message + '\n');
  process.exit(typeof code === 'number' ? code : 1);
}

function usage() {
  process.stderr.write([
    '用法：',
    '  node tools/sign-update.mjs keygen --out-dir <仓库外目录>',
    '  node tools/sign-update.mjs sign --key <私钥pem> --zip <文件> --version <V主.次> --package-url <URL>',
    '       [--delete-file <JSON>] [--announcement-file <JSON>] [--out <路径>] [--allow-http]',
    '说明：--allow-http 仅用于本地测试假源，正式发布禁止使用；私钥不会打印到任何输出。',
  ].join('\n') + '\n');
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--allow-http') {
      out['allow-http'] = true;
      continue;
    }
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        out[token.slice(2, eq)] = token.slice(eq + 1);
        continue;
      }
      const key = token.slice(2);
      if (i + 1 >= argv.length) {
        die('参数 --' + key + ' 缺少值', 1);
      }
      out[key] = argv[i + 1];
      i += 1;
      continue;
    }
    out._.push(token);
  }
  return out;
}

function isValidSourceUrl(raw, allowHttp) {
  if (typeof raw !== 'string') return false;
  const url = raw.trim();
  if (url === '' || url.length > 2048) return false;
  if (/[\x00-\x20\x7F]/.test(url)) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch (e) {
    return false;
  }
  if (!parsed.hostname) return false;
  if (parsed.username !== '' || parsed.password !== '') return false;
  const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
  if (scheme === 'https') return true;
  if (allowHttp === true && scheme === 'http') return true;
  return false;
}

const FORBIDDEN_DELETE = ['api/bootstrap.php', 'api/auth.php', 'api/update.php', 'api/update-core.php'];

function isValidDeletePath(p) {
  if (typeof p !== 'string' || p === '') return false;
  if (p.includes('\\') || p.includes('\0') || /^[A-Za-z]:/.test(p)) return false;
  const segments = p.split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..') return false;
  }
  if (/^api\/[A-Za-z0-9_-]+\.php$/.test(p)) {
    return !FORBIDDEN_DELETE.includes(p);
  }
  const m = /^assets\/(css|js)\/[A-Za-z0-9._\/-]+\.(css|js)$/.exec(p);
  if (m) {
    if (m[1] === 'css' && m[2] === 'css') return true;
    if (m[1] === 'js' && m[2] === 'js') return true;
    return false;
  }
  return false;
}

function daysInMonth(year, month) {
  if (month === 2) {
    return ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0) ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function isValidExpiresAt(value) {
  if (typeof value !== 'string') return false;
  if (value === '') return true;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  if (year < 1 || year > 32767) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  const offset = m[8];
  if (offset !== 'Z') {
    const oh = Number(offset.slice(1, 3));
    const om = Number(offset.slice(4, 6));
    if (oh > 14 || om > 59) return false;
  }
  if (Number.isNaN(Date.parse(value))) return false;
  return true;
}

/* ---------- 规范化签名消息（与 api/update-core.php 逐字节一致） ---------- */

function canonField(key, value) {
  const text = String(value);
  const byteLen = Buffer.byteLength(text, 'utf8');
  return key + ':' + byteLen + ':' + text + '\n';
}

function announcementCanon(ann) {
  if (!ann) return '';
  return canonField('id', ann.id)
    + canonField('level', ann.level)
    + canonField('expires_at', ann.expires_at)
    + canonField('text', ann.text);
}

function manifestSigningPayload(m) {
  const deleteList = Array.isArray(m.delete) ? m.delete : [];
  const deleteHash = crypto.createHash('sha256').update(deleteList.join('\n'), 'utf8').digest('hex');
  let out = 'NEST-UPDATE-V1\n';
  out += canonField('schema', String(m.schema));
  out += canonField('version', String(m.version));
  out += canonField('channel', String(m.channel));
  out += canonField('package_url', String(m.package_url));
  out += canonField('sha256', String(m.sha256));
  out += canonField('size', String(m.size));
  out += canonField('delete_hash', deleteHash);
  out += canonField('announcement_canon', announcementCanon(m.announcement || null));
  return out;
}

/* ---------- keygen ---------- */

function cmdKeygen(args) {
  const outDirArg = args['out-dir'];
  if (typeof outDirArg !== 'string' || outDirArg === '') {
    die('缺少 --out-dir 参数', 1);
  }
  const outDir = path.resolve(outDirArg);
  const rel = path.relative(REPO_ROOT, outDir);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    die('拒绝在仓库目录内生成密钥，请指定仓库外的目录', 3);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const privPath = path.join(outDir, 'nest-update-ed25519-private.pem');
  const pubPath = path.join(outDir, 'nest-update-ed25519-public.pem');
  if (fs.existsSync(privPath) || fs.existsSync(pubPath)) {
    die('目标目录已存在密钥文件，拒绝覆盖', 2);
  }
  const pair = crypto.generateKeyPairSync('ed25519');
  const privPem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
  const pubPem = pair.publicKey.export({ type: 'spki', format: 'pem' });
  fs.writeFileSync(privPath, privPem, { mode: 0o600, flag: 'wx' });
  fs.writeFileSync(pubPath, pubPem, { flag: 'wx' });
  const der = pair.publicKey.export({ type: 'spki', format: 'der' });
  const pubHex = Buffer.from(der.subarray(der.length - 32)).toString('hex');
  process.stdout.write('public_key_hex=' + pubHex + '\n');
  process.stdout.write('private_key_path=' + privPath + '\n');
  process.stdout.write('public_key_path=' + pubPath + '\n');
}

/* ---------- sign ---------- */

function cmdSign(args) {
  const keyArg = args.key;
  const zipArg = args.zip;
  const version = args.version;
  const packageUrl = args['package-url'];
  if (typeof keyArg !== 'string' || keyArg === '' || typeof zipArg !== 'string' || zipArg === ''
    || typeof version !== 'string' || version === '' || typeof packageUrl !== 'string' || packageUrl === '') {
    die('缺少必填参数：--key --zip --version --package-url', 1);
  }
  if (!/^V\d+\.\d+$/.test(version)) {
    die('--version 必须形如 V主.次（例如 V0.47）', 1);
  }
  const allowHttp = args['allow-http'] === true;
  if (!isValidSourceUrl(packageUrl, allowHttp)) {
    die('--package-url 必须是合法的 https 地址（仅本地测试可显式加 --allow-http）', 1);
  }

  let privPem;
  try {
    privPem = fs.readFileSync(path.resolve(keyArg), 'utf8');
  } catch (e) {
    die('无法读取私钥文件', 1);
    return;
  }
  let privateKey;
  try {
    privateKey = crypto.createPrivateKey(privPem);
  } catch (e) {
    die('私钥文件格式无效', 1);
    return;
  }
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    die('私钥必须是 Ed25519 密钥', 1);
  }

  let buf;
  try {
    buf = fs.readFileSync(path.resolve(zipArg));
  } catch (e) {
    die('无法读取安装包文件', 1);
    return;
  }
  const size = buf.length;
  if (size < 1 || size > 16777216) {
    die('安装包大小必须在 1 字节到 16 MB 之间', 1);
  }
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

  let deleteList = [];
  if (args['delete-file'] !== undefined) {
    let rawDel;
    try {
      rawDel = JSON.parse(fs.readFileSync(path.resolve(args['delete-file']), 'utf8'));
    } catch (e) {
      die('--delete-file 不是有效的 JSON 文件', 1);
      return;
    }
    if (!Array.isArray(rawDel)) {
      die('--delete-file 必须是字符串数组', 1);
    }
    for (const item of rawDel) {
      if (typeof item !== 'string' || !isValidDeletePath(item)) {
        die('--delete-file 含非法或禁止删除的路径：' + String(item).slice(0, 80), 1);
      }
    }
    deleteList = rawDel.slice().sort();
  }

  let announcement = null;
  if (args['announcement-file'] !== undefined) {
    let rawAnn;
    try {
      rawAnn = JSON.parse(fs.readFileSync(path.resolve(args['announcement-file']), 'utf8'));
    } catch (e) {
      die('--announcement-file 不是有效的 JSON 文件', 1);
      return;
    }
    if (rawAnn !== null) {
      if (typeof rawAnn !== 'object' || Array.isArray(rawAnn)) {
        die('--announcement-file 必须是 JSON 对象或 null', 1);
      }
      const id = rawAnn.id;
      const level = rawAnn.level;
      const expiresAt = rawAnn.expires_at;
      const text = rawAnn.text;
      if (typeof id !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(id)) {
        die('公告 id 无效', 1);
      }
      if (typeof level !== 'string' || ['info', 'warn', 'critical'].indexOf(level) === -1) {
        die('公告 level 必须是 info / warn / critical', 1);
      }
      if (!isValidExpiresAt(expiresAt)) {
        die('公告 expires_at 必须为空字符串或 ISO 8601 秒级时间', 1);
      }
      if (typeof text !== 'string' || text.trim() === '') {
        die('公告 text 不能为空', 1);
      }
      if (Array.from(text).length > 500) {
        die('公告 text 超过 500 字符', 1);
      }
      if (Buffer.byteLength(text, 'utf8') > 2048) {
        die('公告 text 超过 2048 字节', 1);
      }
      if (/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]/.test(text)) {
        die('公告 text 含非法控制字符', 1);
      }
      announcement = { id: id, level: level, expires_at: expiresAt, text: text };
    }
  }

  const payloadObj = {
    schema: 1,
    version: version,
    channel: 'stable',
    package_url: packageUrl.trim(),
    sha256: sha256,
    size: size,
    delete: deleteList,
    announcement: announcement,
  };
  const canonical = manifestSigningPayload(payloadObj);
  const signature = crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKey).toString('hex');
  const outObj = {
    schema: payloadObj.schema,
    version: payloadObj.version,
    channel: payloadObj.channel,
    package_url: payloadObj.package_url,
    sha256: payloadObj.sha256,
    size: payloadObj.size,
    delete: payloadObj.delete,
    announcement: payloadObj.announcement,
    signature: signature,
  };
  const jsonText = JSON.stringify(outObj, null, 2) + '\n';
  if (args.out !== undefined) {
    if (typeof args.out !== 'string' || args.out === '') {
      die('--out 缺少输出路径', 1);
    }
    const outPath = path.resolve(args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, jsonText);
    process.stdout.write(JSON.stringify({ ok: true, out: outPath, version: version, sha256: sha256, bytes: size }) + '\n');
  } else {
    process.stdout.write(jsonText);
  }
}

const cliArgs = process.argv.slice(2);
const sub = cliArgs[0];
if (sub === 'keygen') {
  cmdKeygen(parseArgs(cliArgs.slice(1)));
} else if (sub === 'sign') {
  cmdSign(parseArgs(cliArgs.slice(1)));
} else {
  usage();
  process.exit(1);
}
