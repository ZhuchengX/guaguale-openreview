#!/usr/bin/env python3
"""Scan the files git would publish for secrets, local paths, private network addresses and personal data.

Exit codes: 0 = clean, 1 = findings, 2 = usage error.
Run with:  python3 -I tools/scan_secrets.py [--require-denylist] [--all-files] [ROOT]
By default only files tracked or staged by git (git ls-files --cached --others --exclude-standard) are read;
--all-files walks every file. Adapted from the scanner in our countersearch_oss repo (same author).

Extra project-specific patterns (names, internal host names) go in tools/scan_denylist.local.txt,
one regular expression per line. That file is git-ignored on purpose: it must never be published.
Known false positives go in tools/scan_allow.txt as  <relative path glob>::<regex>  lines.
"""
import fnmatch, os, re, subprocess, sys

SKIP_DIRS = {'.git', 'node_modules', '.sandbox', 'dist', 'out', '__pycache__', '.venv'}
RULES = [
    ('key', r'sk-ant-[A-Za-z0-9_\-]{20,}'),
    ('key', r'sk-proj-[A-Za-z0-9_\-]{20,}'),
    ('key', r'sk-[A-Za-z0-9]{32,}'),
    ('key', r'AIza[0-9A-Za-z_\-]{35}'),
    ('key', r'gh[pousr]_[A-Za-z0-9]{36,}'),
    ('key', r'xox[abprs]-[A-Za-z0-9\-]{10,}'),
    ('key', r'hf_[A-Za-z0-9]{30,}'),
    ('key', r'\b[0-9a-f]{32}\.[A-Za-z0-9]{16}\b'),
    ('key', r'''(?i)\b(api[_-]?key|secret|token|password|passwd)\b\s*[:=]\s*['"][^'"\s]{16,}['"]'''),
    ('path', r'/Users/[^/\s"\']+/'),
    ('path', r'/home/[^/\s"\']+/'),
    ('path', r'/data\d?/[a-z][a-z0-9_]*/'),
    ('path', r'/private/tmp/claude-'),
    ('path', r'[A-Za-z]:\\Users\\'),
    ('network', r'\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b'),
    ('network', r'\b192\.168\.\d{1,3}\.\d{1,3}\b'),
    ('network', r'\b172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b'),
    ('network', r'\bnode\d{2,3}\b'),
    ('email', r'[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}'),
]
EMAIL_OK = re.compile(r'(noreply|no-reply)@|@(example\.(com|org|net)|users\.noreply\.github\.com)$', re.I)


def load_lines(path):
    if not os.path.exists(path):
        return []
    out = []
    for raw in open(path, encoding='utf-8'):
        s = raw.rstrip('\n')
        if s.strip() and not s.lstrip().startswith('#'):
            out.append(s)
    return out


def mask(s):
    return s[:4] + '…(' + str(len(s)) + ')'


def main(argv):
    require = '--require-denylist' in argv
    args = [a for a in argv if not a.startswith('--')]
    root = os.path.abspath(args[0]) if args else os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
    here = os.path.dirname(os.path.abspath(__file__))
    deny_file = os.path.join(here, 'scan_denylist.local.txt')
    deny = load_lines(deny_file)
    if require and not deny:
        print('scan_secrets: tools/scan_denylist.local.txt is missing or empty (needed with --require-denylist)')
        return 2
    rules = [(k, re.compile(p)) for k, p in RULES] + [('denylist', re.compile(p, re.I)) for p in deny]
    allow = []
    for line in load_lines(os.path.join(here, 'scan_allow.txt')):
        if '::' in line:
            g, rx = line.split('::', 1)
            allow.append((g.strip(), re.compile(rx.strip())))
    skip_files = {os.path.realpath(deny_file), os.path.realpath(os.path.join(here, 'scan_allow.txt'))}
    hits = 0
    files = None
    if '--all-files' not in argv:
        try:
            out = subprocess.run(['git', '-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
                                 capture_output=True, check=True).stdout.decode('utf-8', 'replace')
            files = [os.path.join(root, f) for f in out.split('\0') if f]
        except (OSError, subprocess.CalledProcessError):
            print('scan_secrets: not a git repository; use --all-files')
            return 2
    def walk():
        if files is not None:
            yield from files
            return
        for dp, dns, fns in os.walk(root):
            dns[:] = [d for d in dns if d not in SKIP_DIRS]
            for fn in fns:
                yield os.path.join(dp, fn)
    for p in walk():
        if os.path.realpath(p) in skip_files:
            continue
        rel = os.path.relpath(p, root)
        try:
            with open(p, 'rb') as fh:
                data = fh.read()
        except OSError:
            continue
        if b'\0' in data[:8192]:
            continue
        text = data.decode('utf-8', errors='replace')
        for i, line in enumerate(text.splitlines(), 1):
            for kind, rx in rules:
                for m in rx.finditer(line):
                    s = m.group(0)
                    if kind == 'email' and EMAIL_OK.search(s):
                        continue
                    if any(fnmatch.fnmatch(rel, g) and arx.search(s) for g, arx in allow):
                        continue
                    hits += 1
                    print(f'{rel}:{i}: {kind}: {mask(s)}')
    what = f'{len(files)} git files' if files is not None else 'all files'
    print(f'scan_secrets: {hits} finding(s) in {what} under {os.path.basename(root)}' + ('' if deny else ' (no local denylist loaded)'))
    return 1 if hits else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
