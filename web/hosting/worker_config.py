"""Print a Wrangler config for the project root. No account or network needed.

    python3 web/hosting/public.py --out dist
    python3 web/hosting/worker_config.py --name cinder-sky > wrangler.jsonc

Regenerate after changes to online.mjs so /api/health reports the new version.
"""
import argparse
import hashlib
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
WORKER = Path('web/hosting/online.mjs')


def config(name, assets):
    version = hashlib.sha256((ROOT / WORKER).read_bytes()).hexdigest()[:16]
    return {
        'name': name,
        'main': WORKER.as_posix(),
        'compatibility_date': '2026-09-01',
        'workers_dev': True,
        'preview_urls': False,
        'assets': {
            'directory': assets.as_posix(),
            'binding': 'ASSETS',
            'run_worker_first': ['/api/*'],
        },
        'vars': {'DUEL_VERSION': version},
        'durable_objects': {'bindings': [{'name': 'ROOMS', 'class_name': 'DuelRoom'}]},
        'migrations': [{'tag': 'duel-v1', 'new_sqlite_classes': ['DuelRoom']}],
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--name', default='cinder-sky', help='Worker name')
    parser.add_argument('--assets', default=Path('dist'), type=Path,
                        help='Built static site directory relative to the project root')
    args = parser.parse_args()
    if args.assets.is_absolute() or '..' in args.assets.parts or not args.assets.parts:
        parser.error('--assets must name a subdirectory containing the public site')
    print(json.dumps(config(args.name, args.assets), indent=2))
