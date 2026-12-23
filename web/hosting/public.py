"""Assemble Cinder Sky's public static site. Does not authenticate or deploy.

Run from the repository root with python3 web/hosting/public.py. Publish
only the output directory printed on completion, never its parent.
"""
import argparse
import hashlib
import json
import posixpath
import re
from pathlib import Path
from time import time_ns

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / 'web/public'
SITE = ROOT / 'dist'
MAX_SIZE = 25 * 1024 * 1024
BLOCKED = (b'Rainline-Login', b'<!-- verification-key:', b'__Host-rainline',
           b'BEGIN PRIVATE KEY', b'BEGIN EC PRIVATE KEY', b'BEGIN RSA PRIVATE KEY',
           b'CLOUDFLARE_API_TOKEN', b'Bearer eyJ', b'/Users/')

# No directory walks across project sources or results. Only runtime resources
# and JS reachable from the game entry point may become publicly accessible.
VIEWS = ('ridge', 'lake', 'dusk')
MEDIA = {
    'mark.svg',
    'alpine/relief.png', 'alpine/biome.webp', 'alpine/grain.webp',
    *(f'alpine/{key}.jpg' for key in VIEWS),
    'sky/volume.png', 'sky/erosion.png', 'sky/veil.png',
    *(f'sky/{key}.webp' for key in ('0','1','2','3','4','marine')),
    *(f'audio/{key}.m4a' for key in ('score','boom','shut','unfold','whoosh','impact','splash','ground','radio-en','radio-ko')),
    *(f'sky/thumb-{i}.jpg' for i in range(6)),
    # Retain the GLB fallback for browsers without DecompressionStream.
    *(f'models/{jet}{suffix}' for jet in ('f22','su57') for suffix in
      ('.glb','.bin','-sdf.bin','-paint.jpg','-slope.png','-finish.png')),
}
POSTERS = {f'alpine/brief-{prefix}{jet}.webp' for prefix in ('', 'tall-') for jet in ('f22', 'su57')}
PREVIEWS = POSTERS | {'alpine/relief-packed.bin',
            'models/f22-packed.bin', 'models/su57-packed.bin',
            'sky/volume-preview.png', 'sky/erosion-preview.png'}
VERSIONED = {'src/screen.css', 'vendor/LICENSE', 'vendor/jolt-LICENSE.txt',
             'vendor/firey/LICENSE.txt', 'jeju/TAILFIN-LICENSE.txt'}
RESOURCES = MEDIA | VERSIONED  # Also used by the offline edition.
MODULE = re.compile(r'(?:src/[\w-]+|vendor/(?:jolt|three\.(?:core|nodes|webgpu|tsl)|loaders/GLTFLoader|'
                    r'utils/(?:BufferGeometryUtils|SkeletonUtils)|'
                    r'firey/(?:combustion|exhaust|field|fire|flame-field|math|particles|presets|shader|volume)))\.js')
IMPORT = re.compile(r'''(?m)^\s*(?:import|export)\s+(?:(?:\{[^{}]*\}|[^\n;{}]+?)\s*from\s*)?["']([^"']+)["']''')
IMPORTMAP = re.compile(r'<script type="importmap">(.*?)</script>', re.S)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read(name, folder=WEB):
    path = folder / name
    require(path.is_relative_to(folder), f'Outside source directory: {name}')
    require(path.resolve(strict=True) == path and path.is_file(), f'Not a regular source file: {name}')
    require(0 < path.stat().st_size <= MAX_SIZE, f'Unexpected asset size: {name}')
    data = path.read_bytes()
    require(not any(marker in data for marker in BLOCKED), f'Sensitive content in {name}')
    return data


def modules(aliases, *, studio=False):
    pending = ['src/main.js', 'src/fall.js']  # lazy WASM entry for practice
    if studio:
        pending.append('src/studio.js')  # lazy developer tools, hosted builds only
    found = {}
    while pending:
        name = pending.pop()
        if name in found:
            continue
        require(MODULE.fullmatch(name), f'Unrecognized module: {name}')
        data = found[name] = read(name)
        for spec in IMPORT.findall(data.decode()):
            if spec in aliases:
                path = aliases[spec]
            else:
                require(spec.startswith('.'), f'Unmapped import in {name}: {spec}')
                path = posixpath.join(posixpath.dirname(name), spec)
            pending.append(posixpath.normpath(path))
    return found


def media_url(name, data):
    return f'/assets/{hashlib.sha256(data).hexdigest()}/{name}'


def media_urls(folder):
    """Reconstruct the lookup table from an existing build, checking each file."""
    urls = {}
    for path in folder.rglob('*'):
        require(not path.is_symlink(), f'Unexpected link: {path}')
        if path.is_dir():
            require(any(path.iterdir()), f'Unexpected empty folder: {path}')
            continue
        require(path.is_file() and path.stat().st_nlink == 1, f'Unexpected file: {path}')
        relative = path.relative_to(folder).as_posix()
        _, _, name = relative.partition('/')
        require(name in MEDIA | PREVIEWS and name not in urls, f'Unexpected media: {relative}')
        urls[name] = media_url(name, read(relative, folder))
        require(urls[name] == '/assets/' + relative, f'Modified media: {relative}')
    return urls


def url_table(urls):
    lookup = {'./' + name: url for name, url in urls.items()}
    return b'const urls = ' + json.dumps(lookup, sort_keys=True, separators=(',', ':')).encode()


def headers(version, files, urls=None):
    lines = ['/*', '  X-Content-Type-Options: nosniff',
             '  Referrer-Policy: strict-origin-when-cross-origin']
    for path in ('/','/index.html','/compare','/compare.html','/flight.mp4'):
        lines.extend([path, '  Cache-Control: public, max-age=0, must-revalidate'])
    lines.extend([version+'*', '  Cache-Control: public, max-age=31536000, immutable'])
    if urls is not None:
        lines.extend(['/assets/*', '  Cache-Control: public, max-age=31536000, immutable'])
    else:
        # A previous deployment kept models under the release prefix.
        urls = {name: version + name for name in files}
    for name in sorted(urls):
        if name.endswith('.bin'):
            lines.extend([urls[name], '  Content-Type: application/octet-stream'])
    return '\n'.join(lines)+'\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=SITE, help='Dedicated static site directory')
    site = parser.parse_args().out.expanduser().absolute()
    index = read('index.html').decode()
    compare = read('views.html', Path(__file__).resolve().parent).decode()
    entry = '<html lang="en">'
    require(index.count(entry) == 1 and '<base' not in index.lower(), 'Unexpected index template')
    index = index.replace(entry, '<html lang="en" data-start="match" data-cloud="on">', 1)
    match = IMPORTMAP.search(index)
    require(match and 'src/main.js' in index, 'Missing import map or entry point')
    js = modules(json.loads(match[1])['imports'], studio=True)
    for key in ('src/alpine.js','src/firs.js','src/lake.js','src/asset.js','src/burst.js','src/burstAudio.js',
                'src/sideArt.js','src/prism.js','src/skinPatch.js',
                'src/rehearsal.js','src/lightPanel.js','src/festival.js','src/rounds.js','src/flight.js','src/hotas.js',
                'src/celebration.js','src/decoyArt.js','src/streak.js','src/contacts.js','src/runner.js'):
        require(key in js, f'Missing runtime dependency: {key}')
    require(js.keys().isdisjoint({'src/jeju.js','src/blocks.js','src/outlines.js','src/harbour.js'}),
            'Obsolete geographic data in the public build')
    if __package__:
        from .bundle import available, bundle
    else:
        from bundle import available, bundle
    media = {name: read(name) for name in sorted(MEDIA)}
    if available():
        if __package__:
            from .pack_clouds import pack_clouds
            from .pack_models import pack_models
            from .pack_terrain import pack_terrain
        else:
            from pack_clouds import pack_clouds
            from pack_models import pack_models
            from pack_terrain import pack_terrain
        media.update({name: read(name) for name in sorted(POSTERS)})
        pack_clouds(media)
        pack_models(media)
        pack_terrain(media)
        require(media.keys() == MEDIA | PREVIEWS, 'Unexpected hosted startup assets')
    urls = {name: media_url(name, data) for name, data in media.items()}
    # Pin the complete table in the module graph so there is no mutable
    # manifest request and an asset edit always advances the release.
    marker = b'const urls = null'
    require(js['src/asset.js'].count(marker) == 1, 'Missing asset table marker')
    js['src/asset.js'] = js['src/asset.js'].replace(marker, url_table(urls))
    launch = bundle(js, json.loads(match[1])['imports'])
    assets = js | {name: read(name) for name in sorted(VERSIONED)}
    if launch is not None:
        assets['src/launch.js'] = launch
        assets['src/briefing.js'] = read('src/briefing.js')
    fingerprint = hashlib.sha256()
    for name, data in sorted(assets.items()):
        fingerprint.update(name.encode()+b'\0'+hashlib.sha256(data).digest())
    version = f'/v/{fingerprint.hexdigest()[:16]}/'
    # The import map must precede module preloads. The base covers code,
    # styles and license links. Media references are root-relative.
    lazy = {'vendor/jolt.js', 'src/fall.js', 'src/studio.js', 'src/replay.js', 'src/scenarios.js'}
    ordered = sorted(js.keys() - lazy, key=lambda name: (not name.startswith('vendor/'), name))
    hints = ''.join(f'\n<link rel="modulepreload" href="./{name}">' for name in ordered)
    if launch is not None:
        early = ['src/briefing.js', 'src/match.js', 'src/controlSettings.js', 'src/i18n.js',
                 *sorted(name for name in js if name.startswith('src/ko-'))]
        boot = read('boot.js', Path(__file__).resolve().parent).decode()
        hints = '<script>' + boot.replace('BRIEFING_MODULES', json.dumps(early)).replace(
            'FLIGHT_MODULES', json.dumps(ordered)) + '</script>'
        tag = '<script type="module" src="./src/main.js"></script>'
        require(index.count(tag) == 1, 'Missing game entry')
        index = index.replace(tag, '''<script type="module">
try{await cinderStart()}catch(error){
  window.cinderBriefing?.detach()
  window.cinderBriefing?.reveal()
  document.getElementById('progress').textContent=document.documentElement.lang==='ko'?
    '불러오지 못했습니다. 새로고침해 주세요.':'Game failed to load. Refresh the page to retry.'
  console.error(error)
}
</script>''')
    index = index[:match.end()]+hints+index[match.end():]
    # A non-visual release marker also lets deployment checks distinguish
    # the updated pages from the initial direct upload of the same assets.
    head = (f'<head>\n<base href="{version}">\n'
            f'<meta name="cinder-sky-release" content="{fingerprint.hexdigest()[:16]}">\n'
            f'<meta name="rainline-release" content="{fingerprint.hexdigest()[:16]}">')
    index = index.replace('<head>', head, 1)
    require('<base href=' in index, 'Missing version prefix')
    require(compare.count('<head>') == 1 and '<base' not in compare.lower(),
            'Unexpected views template')
    compare = compare.replace('<head>', head, 1)
    for name, url in urls.items():
        index = index.replace(f'"{name}"', f'"{url}"')
        compare = compare.replace(f'"{name}"', f'"{url}"')
    for key in VIEWS:
        require(urls[f'alpine/{key}.jpg'] in compare, f'Missing preview: {key}')
    require(not site.is_symlink(), 'Unsafe destination')
    site = site.resolve()
    require(not site.is_relative_to(WEB), 'Output would overwrite web sources')
    site.mkdir(parents=True,exist_ok=True)
    # Separate on-demand movie so a new edit never invalidates the game cache.
    movie = read('alpine/flight.mp4')
    require(movie[4:8] == b'ftyp', 'Invalid gallery movie')
    pages = {'flight.mp4':movie, 'index.html':index.encode(), 'compare.html':compare.encode(),
             '_headers':headers(version, assets, urls).encode()}
    require(all(not p.is_symlink() and (p.name in {'v', 'assets'} and p.is_dir() or
                p.name in pages and p.is_file() and p.stat().st_nlink == 1) for p in site.iterdir()),
            'Output must be a dedicated static site directory')
    # Keep the root stable. Quickly renaming and reusing a parent directory
    # may cause synced copies of a new subtree to land in the old folder.
    target = site / version.strip('/')
    require(not target.is_symlink(), 'Unexpected version symlink')
    if target.exists():
        require(all(not p.is_symlink() and (p.is_dir() or (p.is_file() and p.stat().st_nlink == 1
                    and p.relative_to(target).as_posix() in assets))
                    for p in target.rglob('*')), 'Unrecognized files in versioned directory')
    shared = site / 'assets'
    if shared.exists() and media_urls(shared) != urls:
        shared.rename(site.with_name(f'{site.name}-previous-assets-{time_ns()}'))
    output = {version.strip('/') + '/' + name: data for name, data in assets.items()}
    output.update({urls[name].lstrip('/'): data for name, data in media.items()})
    for name, data in output.items():
        dest = site / name
        dest.parent.mkdir(parents=True,exist_ok=True)
        if not dest.exists() or dest.read_bytes()!=data:
            dest.write_bytes(data)
    for name,data in pages.items():
        (site/name).write_bytes(data)
    for previous in (site/'v').iterdir():
        if previous != target:
            require(previous.is_dir() and re.fullmatch('[a-f0-9]{16}',previous.name)
                    and not previous.is_symlink(), 'Unexpected contents in v/')
            previous.rename(site.with_name(f'{site.name}-previous-{previous.name}-{time_ns()}'))
    expected = set(pages) | set(output)
    require(expected == {p.relative_to(site).as_posix() for p in site.rglob('*') if p.is_file()},
            'Unexpected output. Rebuild into an empty local folder with --out')
    print(f'{len(js)} JS modules under {version} and {len(media)} shared assets under /assets/')
    print(site)


if __name__ == '__main__':
    main()
