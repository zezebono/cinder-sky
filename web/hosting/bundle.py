"""Optional hosted launch bundle. A Python-only build keeps the module graph."""
import json
from pathlib import Path
from shutil import which
from subprocess import run

ROOT = Path(__file__).resolve().parents[2]


def available():
    return bool(which('node') and (ROOT / 'node_modules/esbuild/package.json').is_file())


def bundle(js, aliases):
    node = which('node')
    package = ROOT / 'node_modules/esbuild/package.json'
    if not node or not package.is_file():
        return None
    pinned = json.loads((ROOT / 'package.json').read_bytes())['devDependencies']['esbuild']
    if json.loads(package.read_bytes())['version'] != pinned:
        raise ValueError('Unexpected esbuild version. Run npm ci before building.')
    # Use the already validated module bytes, including the hashed asset URLs.
    payload = {'aliases': aliases, 'sources': {name: data.decode() for name, data in js.items()}}
    process = run([node, Path(__file__).with_suffix('.mjs')], cwd=ROOT, check=True,
                  input=json.dumps(payload, ensure_ascii=False).encode(), stdout=-1)
    return process.stdout
