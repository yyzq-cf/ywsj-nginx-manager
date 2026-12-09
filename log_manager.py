"""
日志轮转与自动清理

策略：
  1. 单个日志文件超过 max_mb 时，压缩归档为 <name>.YYYYmmdd-HHMMSS.gz 并清空原文件
     （copytruncate 思路：保持 inode 不变，Nginx 继续写原句柄）
  2. 主日志按行时间戳裁剪，只保留最近 retention_days 天
  3. 归档文件（*.log.* / *.gz）超过 retention_days 直接删除

可单独运行（供 cron 调用）：
  python3 log_manager.py --auto      # 读取 Web 设置后执行
  python3 log_manager.py --dry-run   # 只打印，不修改
"""
import glob
import gzip
import os
import re
import shutil
import sqlite3
import sys
import time
from datetime import datetime, timedelta

LOG_DIR = os.environ.get('NGINX_LOG_DIR', '/var/log/nginx')
DB_PATH = os.environ.get('SQLITE_DB', '/data/nginx_manager.db')

DEFAULT_SETTINGS = {
    'enabled': True,
    'retention_days': 7,
    'max_mb': 200,
}

MONTHS = {
    'Jan': 1, 'Feb': 2, 'Mar': 3, 'Apr': 4, 'May': 5, 'Jun': 6,
    'Jul': 7, 'Aug': 8, 'Sep': 9, 'Oct': 10, 'Nov': 11, 'Dec': 12,
}

# access: [08/Dec/2026:15:16:25 +0000]
RE_ACCESS = re.compile(r'\[(\d{2})/([A-Za-z]{3})/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})\]')
# error: 2026/12/08 15:16:25 [error] ...
RE_ERROR = re.compile(r'^(\d{4})/(\d{2})/(\d{2}) (\d{2}):(\d{2}):(\d{2})')

# 归档文件：access.log.20261208-234500.gz / access.log.20261208 / access.log.1 / access.log.1.gz
RE_ARCHIVE = re.compile(r'\.log\.(\d{8}(-\d{6})?|\d+)(\.gz)?$')

# 单文件超过此大小才做按行裁剪，避免把超大文件读进内存
TRIM_MAX_BYTES = 64 * 1024 * 1024


# ---------------- 设置 ----------------

def get_settings():
    """从 SQLite settings 表读取清理策略，失败回退默认值"""
    s = dict(DEFAULT_SETTINGS)
    try:
        if os.path.exists(DB_PATH):
            con = sqlite3.connect('file:%s?mode=ro' % DB_PATH, uri=True)
            try:
                rows = con.execute(
                    "SELECT key, value FROM settings WHERE key IN "
                    "('log_cleanup_enabled','log_retention_days','log_max_mb')"
                ).fetchall()
            finally:
                con.close()
            kv = dict(rows)
            if 'log_cleanup_enabled' in kv:
                s['enabled'] = str(kv['log_cleanup_enabled']).lower() in ('1', 'true', 'yes', 'on')
            if 'log_retention_days' in kv:
                s['retention_days'] = max(1, min(365, int(kv['log_retention_days'])))
            if 'log_max_mb' in kv:
                s['max_mb'] = max(4, min(4096, int(kv['log_max_mb'])))
    except Exception as e:  # noqa: BLE001
        print('[log_manager] read settings failed: %s' % e, file=sys.stderr)
    return s


# ---------------- 文件枚举 ----------------

def list_log_files():
    """当前正在写入的日志文件（不含归档、不含本工具日志）"""
    files = []
    for p in glob.glob(os.path.join(LOG_DIR, '*.log')):
        if not os.path.isfile(p):
            continue
        if os.path.basename(p).startswith('.'):
            continue
        files.append(p)
    return sorted(files)


def list_archives():
    out = []
    for p in glob.glob(os.path.join(LOG_DIR, '*.log.*')):
        if not os.path.isfile(p) or os.path.basename(p).startswith('.'):
            continue
        if RE_ARCHIVE.search(os.path.basename(p)):
            out.append(p)
    return sorted(out)


def human_size(n):
    n = float(n or 0)
    for unit in ('B', 'KB', 'MB', 'GB'):
        if n < 1024 or unit == 'GB':
            return f'{n:.1f} {unit}' if unit != 'B' else f'{int(n)} B'
        n /= 1024
    return f'{n:.1f} GB'


def usage():
    """当前日志占用统计"""
    main_files = list_log_files()
    archives = list_archives()
    main_bytes = sum(os.path.getsize(p) for p in main_files)
    archive_bytes = sum(os.path.getsize(p) for p in archives)
    return {
        'main_bytes': main_bytes,
        'archive_bytes': archive_bytes,
        'total_bytes': main_bytes + archive_bytes,
        'main_files': len(main_files),
        'archive_files': len(archives),
        'main_human': human_size(main_bytes),
        'archive_human': human_size(archive_bytes),
        'total_human': human_size(main_bytes + archive_bytes),
    }


# ---------------- 时间解析 ----------------

def parse_line_time(line):
    m = RE_ACCESS.search(line)
    if m:
        d, mon, y, H, M, S, tz = m.groups()
        month = MONTHS.get(mon.capitalize())
        if not month:
            return None
        try:
            return datetime(int(y), month, int(d), int(H), int(M), int(S))
        except ValueError:
            return None
    m = RE_ERROR.match(line)
    if m:
        y, mo, d, H, M, S = m.groups()
        try:
            return datetime(int(y), int(mo), int(d), int(H), int(M), int(S))
        except ValueError:
            return None
    return None


# ---------------- 轮转 ----------------

def rotate_file(path, max_bytes, dry_run=False):
    """超过大小上限 → gzip 归档 + 截断原文件（保持 inode）"""
    try:
        size = os.path.getsize(path)
    except OSError:
        return None
    if size <= max_bytes:
        return None
    ts = datetime.now().strftime('%Y%m%d-%H%M%S')
    archive = '%s.%s.gz' % (path, ts)
    if dry_run:
        return {'path': path, 'archive': archive, 'size': size}
    tmp = archive + '.tmp'
    try:
        with open(path, 'rb') as src, gzip.open(tmp, 'wb', compresslevel=6) as dst:
            shutil.copyfileobj(src, dst, length=1024 * 1024)
        os.replace(tmp, archive)
        with open(path, 'r+b') as f:
            f.truncate(0)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return {'path': path, 'archive': archive, 'size': size}


# ---------------- 按日期裁剪 ----------------

def trim_by_date(path, days, dry_run=False):
    """保留最近 days 天的行，原地覆盖（保持 inode，Nginx 无需 reload）"""
    try:
        size = os.path.getsize(path)
    except OSError:
        return None
    if size == 0 or size > TRIM_MAX_BYTES:
        return None

    cutoff = datetime.now() - timedelta(days=days)
    kept = 0
    dropped = 0
    kept_unparsed = 0
    tmp = path + '.trim.tmp'

    try:
        with open(path, 'r', errors='replace') as src, \
                open(tmp, 'w', errors='replace') as dst:
            for line in src:
                if not line.strip():
                    continue
                ts = parse_line_time(line)
                if ts is None or ts >= cutoff:
                    dst.write(line)
                    kept += 1
                    if ts is None:
                        kept_unparsed += 1
                else:
                    dropped += 1
        if dropped == 0:
            os.unlink(tmp)
            return None
        if dry_run:
            os.unlink(tmp)
            return {'path': path, 'kept': kept, 'dropped': dropped, 'kept_unparsed': kept_unparsed}
        # 覆盖回原文件：保持 inode，Nginx 的写入句柄继续有效
        shutil.copymode(path, tmp)
        shutil.copyfile(tmp, path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    return {'path': path, 'kept': kept, 'dropped': dropped, 'kept_unparsed': kept_unparsed}


# ---------------- 主流程 ----------------

def cleanup(retention_days=None, max_mb=None, dry_run=False, only_size=False):
    settings = get_settings()
    days = int(retention_days if retention_days is not None else settings['retention_days'])
    max_bytes = int(max_mb if max_mb is not None else settings['max_mb']) * 1024 * 1024
    days = max(1, min(365, days))

    before = usage()
    result = {'rotated': [], 'trimmed': [], 'deleted': [], 'freed_bytes': 0}

    # 1. 超限轮转
    for p in list_log_files():
        r = rotate_file(p, max_bytes, dry_run=dry_run)
        if r:
            result['rotated'].append(r)

    # 2. 按日期裁剪（only_size=True 时跳过，用于“只处理超大文件”场景）
    if not only_size:
        for p in list_log_files():
            r = trim_by_date(p, days, dry_run=dry_run)
            if r:
                result['trimmed'].append(r)

    # 3. 删除过期归档
    if not only_size:
        cutoff_ts = time.time() - days * 86400
        for p in list_archives():
            try:
                if os.path.getmtime(p) < cutoff_ts:
                    size = os.path.getsize(p)
                    if not dry_run:
                        os.unlink(p)
                    result['deleted'].append({'path': p, 'size': size})
            except OSError:
                continue

    after = usage() if not dry_run else before
    # freed_bytes 仅按前后占用差值统计（rotated 只是压缩归档，未真正释放空间）
    result['freed_bytes'] = max(0, before['total_bytes'] - after['total_bytes'])
    result['before'] = before
    result['after'] = after
    result['retention_days'] = days
    result['max_mb'] = max_bytes // (1024 * 1024)
    result['dry_run'] = dry_run
    return result


def main(argv):
    dry = '--dry-run' in argv
    if '--auto' in argv or '--dry-run' in argv:
        s = get_settings()
        if not s['enabled'] and not dry:
            print('[log_manager] auto cleanup disabled, skip')
            return 0
        r = cleanup(s['retention_days'], s['max_mb'], dry_run=dry)
        print('[log_manager] %s retention=%dd max=%dMB rotated=%d trimmed=%d deleted=%d freed=%.2fMB' % (
            'DRY-RUN' if dry else 'DONE',
            r['retention_days'], r['max_mb'],
            len(r['rotated']), len(r['trimmed']), len(r['deleted']),
            r['freed_bytes'] / 1048576.0,
        ))
        return 0
    print('usage: log_manager.py [--auto] [--dry-run]')
    return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
