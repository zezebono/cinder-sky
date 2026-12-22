# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow==12.3.0"]
# ///
"""Create each compact browser model and its separate full-resolution textures.

Run with Python 3.10+ and Pillow, or uv run web/model/pack.py.
Only embedded material images are resampled. The GLBs still work with the
existing GLTFLoader and contain byte-identical geometry and animation data.
"""
from copy import deepcopy
import gzip
from io import BytesIO
import json
from pathlib import Path
import struct

from PIL import Image


ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / 'web/public/models'
MAPS = {
    # Keep tangent normals in a lossless format after downsampling. JPEG
    # chroma subsampling would damage normal vectors or mix packed channels.
    'slope': (1536, 'image/png', {}),
    'paint': (1536, 'image/jpeg', dict(quality=88, subsampling=0)),
    'finish': (1024, 'image/jpeg', dict(quality=86, subsampling=0)),
}


def read_glb(blob):
    magic, version, size, n, kind = struct.unpack_from('<4sIII4s', blob)
    assert (magic, version, size, kind) == (b'glTF', 2, len(blob), b'JSON')
    doc = json.loads(blob[20:20+n])
    bsize, bkind = struct.unpack_from('<I4s', blob, 20+n)
    payload = memoryview(blob)[28+n:]
    assert bkind == b'BIN\0' and bsize == len(payload)
    assert len(doc['buffers']) == 1 and 'uri' not in doc['buffers'][0]
    assert bsize - doc['buffers'][0]['byteLength'] in range(4)
    return doc, payload


def view_bytes(view, payload):
    start = view.get('byteOffset', 0)
    assert view['buffer'] == 0 and start % 4 == 0
    end = start + view['byteLength']
    assert start >= 0 and end <= len(payload)
    return payload[start:end]


def aligned(data, padding):
    return data + padding * (-len(data) % 4)


def repack(original, name):
    source, payload = read_glb(original)
    doc = deepcopy(source)
    parts = {entry['bufferView']: entry for entry in doc['images']}
    assert len(parts) == len(MAPS) == len(doc['images'])
    assert not {accessor.get('bufferView') for accessor in doc['accessors']} & parts.keys()
    assert {entry['name'] for entry in parts.values()} == {name+'-'+m for m in MAPS}
    packed = bytearray()
    for idx, view in enumerate(doc['bufferViews']):
        raw = view_bytes(view, payload)
        if idx in parts:
            entry = parts[idx]
            role = entry['name'].removeprefix(name+'-')
            side, mime, options = MAPS[role]
            with Image.open(BytesIO(raw)) as image:
                assert image.size == (4096, 4096) and image.mode == 'RGB'
                reduced = image.resize((side, side), Image.Resampling.LANCZOS)
            stream = BytesIO()
            reduced.save(stream, format=mime.split('/')[1], optimize=True, **options)
            raw = stream.getvalue()
            entry['mimeType'] = mime
        view.update(byteOffset=len(packed), byteLength=len(raw))
        packed.extend(raw)
        packed.extend(b'\0' * (-len(packed) % 4))
    doc['buffers'][0]['byteLength'] = len(packed)
    metadata = aligned(json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode(), b' ')
    blob = (struct.pack('<4sIII4s', b'glTF', 2, 28+len(metadata)+len(packed), len(metadata), b'JSON')
            + metadata + struct.pack('<I4s', len(packed), b'BIN\0') + packed)
    check, data = read_glb(blob)
    assert check == doc
    for key in source.keys() - {'buffers', 'bufferViews', 'images'}:
        assert check[key] == source[key]
    for idx, after in enumerate(doc['bufferViews']):
        if idx in parts:
            role = parts[idx]['name'].removeprefix(name+'-')
            side, mime, _ = MAPS[role]
            with Image.open(BytesIO(view_bytes(after, data))) as saved:
                assert saved.size == (side, side) and Image.MIME[saved.format] == mime
                saved.load()
        else:
            assert view_bytes(after, data) == view_bytes(source['bufferViews'][idx], payload)
    return blob


def package(name):
    source = (MODELS / (name + '.glb')).read_bytes()
    compact = gzip.compress(repack(source, name), compresslevel=6, mtime=0)
    doc, payload = read_glb(source)
    images = {img['name']: img for img in doc['images']}
    for suffix in ('paint.jpg', 'finish.png', 'slope.png'):
        role, extension = suffix.split('.')
        image = images[name + '-' + role]
        assert image['mimeType'] == ('image/jpeg' if extension == 'jpg' else 'image/png')
        data = view_bytes(doc['bufferViews'][image['bufferView']], payload)
        path = MODELS / (name + '-' + suffix)
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)
    (MODELS / (name + '.bin')).write_bytes(compact)
    print(f'{name} | {len(source):,} bytes GLB | {len(compact):,} bytes compact | geometry verified')


if __name__ == '__main__':
    for model in ('f22', 'su57'):
        package(model)
