"""Check browser package pins, or stage verified npm files outside the live game."""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile

WEB = Path(__file__).resolve().parents[1]
VENDOR = WEB / 'public/vendor'
LOCK = WEB / 'qa/libraries.json'
FILES = {
    'three': {
        'LICENSE': 'LICENSE',
        **{f'three.{part}.js': f'build/three.{part}.js' for part in ('core', 'nodes', 'webgpu', 'tsl')},
        **{file: f'examples/jsm/{file}' for file in
           ('loaders/GLTFLoader.js', 'utils/BufferGeometryUtils.js', 'utils/SkeletonUtils.js')},
    },
    'jolt-physics': {'jolt.js': 'dist/jolt-physics.wasm-compat.js', 'jolt-LICENSE.txt': 'LICENSE'},
}


def get(url):
    return subprocess.check_output(['curl', '--fail', '--silent', '--show-error', '--max-time', '90',
                                    '--retry', '2', url])


def stable(version):
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', version):
        raise ValueError(f'Expected a stable version, got {version}')
    return tuple(int(n) for n in version.split('.'))


def digest(files):
    # Include paths as well as contents. Any local patch needs review before replacement.
    total = hashlib.sha256()
    for path, data in sorted(files.items()):
        total.update(path.encode() + b'\0' + hashlib.sha256(data).digest())
    return total.hexdigest()


def check_firey(pin, offline):
    # This source-only dependency has a local nozzle patch. Never replace it
    # with a similarly named npm package or an unreviewed development snapshot.
    files = {p.relative_to(VENDOR).as_posix(): p.read_bytes() for p in (VENDOR / 'firey').iterdir()
             if p.suffix in ('.js', '.txt')}
    patch = LOCK.with_name('firey-exhaust.patch').read_bytes()
    if digest(files) != pin['sha256'] or hashlib.sha256(patch).hexdigest() != pin['patchSha256']:
        raise ValueError('FireyJS vendor files or Cinder Sky nozzle patch changed')
    print('fireyjs', pin['version'], 'verified with nozzle patch', flush=True)
    if not offline:
        meta = json.loads(get('https://raw.githubusercontent.com/maxliebscher/FireyJS/main/package.json'))
        if meta['name'] != 'fireyjs':
            raise ValueError('Unexpected FireyJS source')
        version = meta['version']
        if '-' not in version and stable(version) > stable(pin['version']):
            print('fireyjs', version, 'review upstream release and reapply firey-exhaust.patch before staging')


def unpack(name, version, integrity, archive):
    checksum = 'sha512-' + base64.b64encode(hashlib.sha512(archive).digest()).decode()
    if checksum != integrity:
        raise ValueError(f'{name} archive checksum mismatch')
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as package:
        def read(path):
            info = package.getmember('package/' + path)
            if not info.isfile() or not 0 < info.size < 25 * 1024 ** 2:
                raise ValueError(f'Unexpected archive entry {path}')
            return package.extractfile(info).read()
        meta = json.loads(read('package.json'))
        if (meta['name'], meta['version']) != (name, version):
            raise ValueError('Package identity mismatch')
        return {target: read(src) for target, src in FILES[name].items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--offline', action='store_true', help='Check local files only')
    group.add_argument('--stage', type=Path, help='Create a NEW folder containing candidate files and pins')
    args = parser.parse_args()
    pins = json.loads(LOCK.read_text())
    staged = {}
    for name, paths in FILES.items():
        pin = pins[name]
        files = {path: (VENDOR / path).read_bytes() for path in paths}
        if digest(files) != pin['sha256']:
            raise ValueError(f'{name} local files differ from the verified release')
        print(name, pin['version'], 'verified', flush=True)
        if args.offline:
            continue
        registry = 'https://registry.npmjs.org/' + name
        meta = json.loads(get(registry + '/latest'))
        version = meta['version']
        if meta['name'] != name:
            raise ValueError('Unexpected npm package')
        if stable(version) <= stable(pin['version']):
            continue
        print(name, 'available', version, flush=True)
        if args.stage:
            archive = get(f'{registry}/-/{name}-{version}.tgz')
            integrity = meta['dist']['integrity']
            candidate = unpack(name, version, integrity, archive)
            staged.update(candidate)
            pins[name] = dict(version=version, integrity=integrity, sha256=digest(candidate))
    check_firey(pins['fireyjs'], args.offline)
    if staged:
        args.stage.mkdir()
        for path, data in staged.items():
            out = args.stage / 'vendor' / path
            out.parent.mkdir(exist_ok=True, parents=True)
            out.write_bytes(data)
        (args.stage / LOCK.name).write_text(json.dumps(pins, indent=2) + '\n')
        print('Staged for browser checks in', args.stage)


if __name__ == '__main__':
    main()
