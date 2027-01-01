#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Nest-API 发布打包与校验。

用法（在仓库任意位置执行均可，路径以本脚本所在仓库为准）：
    python tools/pack.py            生成更新包与完整包，并立即校验
    python tools/pack.py --verify   仅重新打开两个包校验（不重写）

产物（仓库根）：
    nest-ledger-update.zip  更新包：index.html / schema.sql / api/*.php / assets/{css,js,img}/*
    nest-ledger-full.zip    完整包：更新包全部内容 + install/index.php

两个包均逐条用 ZipInfo 写入，显式设置 Unix 0644（create_system = 3），
避免 Python 默认 DOS / 0600 条目在 Linux 解压后导致 Nginx / PHP-FPM 403。
"""

import argparse
import hashlib
import os
import stat
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
UPDATE_NAME = "nest-ledger-update.zip"
FULL_NAME = "nest-ledger-full.zip"
UPDATE_ZIP = ROOT / UPDATE_NAME
FULL_ZIP = ROOT / FULL_NAME

COMPRESS_LEVEL = 9
ZIP_DATE = (2026, 12, 29, 0, 0, 0)

UPDATE_EXCLUDED_NAMES = ("api/setup.php", "config.php", "install.token", "install.lock")
FULL_EXCLUDED_NAMES = ("config.php", "install.token", "install.lock")
FORBIDDEN_PREFIXES = ("data/", ".workbuddy/", "tests/", "tools/")
FORBIDDEN_SUFFIXES = (".md", ".zip", ".sqlite", ".sqlite3", ".db")


class PackError(Exception):
    """打包 / 校验失败。"""


def _rel(path):
    return path.relative_to(ROOT).as_posix()


def _list_files(rel_dir):
    base = ROOT / rel_dir
    if not base.is_dir():
        raise PackError("缺少目录：%s" % rel_dir)
    files = [p for p in base.rglob("*") if p.is_file()]
    return sorted(files, key=lambda p: _rel(p))


def collect_update_members():
    """更新包条目清单（相对仓库根，正斜杠，顺序确定）。"""
    members = []
    for rel in ("index.html", "schema.sql"):
        if not (ROOT / rel).is_file():
            raise PackError("缺少必需文件：%s" % rel)
        members.append(rel)

    for php in sorted((ROOT / "api").glob("*.php"), key=lambda p: p.name):
        rel = _rel(php)
        if rel == "api/setup.php":
            continue
        members.append(rel)

    for rel_dir in ("assets/css", "assets/js", "assets/img"):
        members.extend(_rel(p) for p in _list_files(rel_dir))
    return members


def collect_full_members():
    """完整包条目清单 = 更新包全部内容 + install/index.php。"""
    install_entry = "install/index.php"
    if not (ROOT / install_entry).is_file():
        raise PackError("缺少必需文件：%s" % install_entry)
    return collect_update_members() + [install_entry]


def _write_zip(out_path, members):
    """逐条 ZipInfo 写入，Unix 0644，ZIP_DEFLATED 级别 9，原子替换。"""
    tmp_path = out_path.with_name(out_path.name + ".tmp")
    try:
        with zipfile.ZipFile(
            tmp_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=COMPRESS_LEVEL
        ) as zf:
            for name in members:
                src = ROOT / name
                if not src.is_file():
                    raise PackError("待打包文件不存在：%s" % name)
                info = zipfile.ZipInfo(filename=name, date_time=ZIP_DATE)
                info.create_system = 3  # Unix
                info.external_attr = (stat.S_IFREG | 0o644) << 16
                info.compress_type = zipfile.ZIP_DEFLATED
                zf.writestr(
                    info,
                    src.read_bytes(),
                    compress_type=zipfile.ZIP_DEFLATED,
                    compresslevel=COMPRESS_LEVEL,
                )
        os.replace(tmp_path, out_path)
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


def _read_zip(out_path):
    if not out_path.is_file():
        raise PackError("包不存在：%s（先执行 python tools/pack.py）" % out_path.name)
    try:
        with zipfile.ZipFile(out_path, "r") as zf:
            return zf.namelist(), list(zf.infolist()), zf.testzip()
    except zipfile.BadZipFile as exc:
        raise PackError("%s 不是有效的 zip：%s" % (out_path.name, exc))


def _check_common(info, pkg_name):
    name = info.filename
    if info.create_system != 3:
        raise PackError("%s: %s 主机类型不是 Unix（create_system=%r）" % (pkg_name, name, info.create_system))
    mode = (info.external_attr >> 16) & 0o777
    if mode != 0o644:
        raise PackError("%s: %s 权限不是 0644（实际 %04o）" % (pkg_name, name, mode))
    if not stat.S_ISREG(info.external_attr >> 16):
        raise PackError("%s: %s 不是普通文件条目" % (pkg_name, name))
    if info.is_dir():
        raise PackError("%s: %s 是目录条目（不应出现）" % (pkg_name, name))


def _check_exclusions(pkg_name, names, excluded_names):
    for name in names:
        if name in excluded_names:
            raise PackError("%s: 不应包含 %s" % (pkg_name, name))
        for prefix in FORBIDDEN_PREFIXES:
            if name.startswith(prefix):
                raise PackError("%s: 不应包含 %s 下的条目（%s）" % (pkg_name, prefix, name))
        for suffix in FORBIDDEN_SUFFIXES:
            if name.endswith(suffix):
                raise PackError("%s: 不应包含 %s 类型条目（%s）" % (pkg_name, suffix, name))


def _verify_one(out_path, expected, pkg_name, kind):
    names, infos, bad = _read_zip(out_path)
    if bad is not None:
        raise PackError("%s: testzip() 报告损坏条目：%s" % (pkg_name, bad))

    if len(names) != len(set(names)):
        raise PackError("%s: 存在重复条目" % pkg_name)

    expected_set = set(expected)
    actual_set = set(names)
    if actual_set != expected_set:
        missing = sorted(expected_set - actual_set)
        extra = sorted(actual_set - expected_set)
        raise PackError(
            "%s: 条目集合与预期不一致（少 %d / 多 %d）：缺少=%s；多余=%s"
            % (pkg_name, len(missing), len(extra), missing[:10], extra[:10])
        )

    for info in infos:
        _check_common(info, pkg_name)

    if kind == "update":
        _check_exclusions(pkg_name, names, UPDATE_EXCLUDED_NAMES)
        install_entries = sorted(n for n in names if n.startswith("install/"))
        if install_entries:
            raise PackError("%s: 更新包不应包含 install/ 下的条目：%s" % (pkg_name, install_entries))
    else:
        if "install/index.php" not in actual_set:
            raise PackError("%s: 缺少 install/index.php" % pkg_name)
        if "schema.sql" not in actual_set:
            raise PackError("%s: 缺少 schema.sql" % pkg_name)
        _check_exclusions(pkg_name, names, FULL_EXCLUDED_NAMES)
        install_entries = sorted(n for n in names if n.startswith("install/"))
        if install_entries != ["install/index.php"]:
            raise PackError("%s: install/ 下只应包含 install/index.php（实际：%s）" % (pkg_name, install_entries))

    return names


def summary(out_path):
    data = out_path.read_bytes()
    with zipfile.ZipFile(out_path, "r") as zf:
        names = zf.namelist()
    return {
        "name": out_path.name,
        "entries": len(names),
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    }


def print_summary(info):
    print("[pack] %s: entries=%d bytes=%d sha256=%s" % (info["name"], info["entries"], info["bytes"], info["sha256"]))


def build_and_verify():
    update_members = collect_update_members()
    full_members = collect_full_members()

    _write_zip(UPDATE_ZIP, update_members)
    _write_zip(FULL_ZIP, full_members)

    verify_only()


def verify_only():
    update_expected = collect_update_members()
    full_expected = collect_full_members()

    u_names = _verify_one(UPDATE_ZIP, update_expected, UPDATE_NAME, "update")
    f_names = _verify_one(FULL_ZIP, full_expected, FULL_NAME, "full")

    for info in (summary(UPDATE_ZIP), summary(FULL_ZIP)):
        print_summary(info)

    print(
        "[verify] OK %s: %d 条（Unix 0644，无 install/ / config.php / setup.php / *.md / tests/）"
        % (UPDATE_NAME, len(u_names))
    )
    print(
        "[verify] OK %s: %d 条（含 install/index.php 与 schema.sql，无 config.php / install.token / install.lock）"
        % (FULL_NAME, len(f_names))
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description="Nest-API 发布打包与校验（更新包 + 完整包）")
    parser.add_argument("--verify", action="store_true", help="仅校验现有两个包，不重新生成")
    args = parser.parse_args(argv)

    try:
        if args.verify:
            verify_only()
        else:
            build_and_verify()
    except PackError as exc:
        print("[pack] FAILED: %s" % exc, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
