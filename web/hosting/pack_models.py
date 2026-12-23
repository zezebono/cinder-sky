"""Losslessly rearrange the compact GLBs for the hosted launch only."""
from array import array
import gzip
from io import BytesIO
import json
from struct import unpack_from
import sys

PACKED_MODELS = {'models/f22-packed.bin', 'models/su57-packed.bin'}


def pack_model(source):
    raw = bytearray(gzip.decompress(source))
    magic, version, size, length, kind = unpack_from('<4sIII4s', raw)
    if (magic, version, size, kind) != (b'glTF', 2, len(raw), b'JSON'):
        raise ValueError('Expected a compact GLB')
    doc = json.loads(raw[20:20+length])
    binary = 28 + length
    if unpack_from('<I4s', raw, binary-8) != (len(raw)-binary, b'BIN\0'):
        raise ValueError('Missing GLB binary chunk')
    # The decoder in render.js walks the same accessors. Vertex colours
    # compress better as-is. Embedded images and JSON remain untouched.
    ids = set()
    for mesh in doc['meshes']:
        for primitive in mesh['primitives']:
            attrs = primitive['attributes']
            ids.update((primitive.get('indices'), attrs.get('POSITION'),
                        attrs.get('NORMAL'), attrs.get('TEXCOORD_0')))
    ranges = []
    for index in sorted(ids - {None}):
        attr = doc['accessors'][index]
        view = doc['bufferViews'][attr['bufferView']]
        channels = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[attr['type']]
        width = {5123: 2, 5125: 4, 5126: 4}[attr['componentType']]
        stride = width * channels
        start = binary + view.get('byteOffset', 0)
        end = start + view['byteLength']
        if (view['buffer'] != 0 or 'sparse' in attr or attr.get('byteOffset', 0)
                or view.get('byteStride', stride) != stride or end-start != stride*attr['count']
                or not binary <= start < end <= len(raw)
                or any(start < high and end > low for low, high in ranges)):
            raise ValueError('Expected distinct, dense geometry buffers')
        ranges.append((start, end))
        # Subtract bit patterns, never floats. Group each byte lane of each
        # component so gzip sees repeating high bytes and small index deltas.
        words = array('H' if width == 2 else 'I', raw[start:end])
        if sys.byteorder != 'little':
            words.byteswap()
        mask = (1 << (8 * width)) - 1
        delta = words[:channels]
        delta.extend((a-b) & mask for a, b in zip(words[channels:], words))
        if sys.byteorder != 'little':
            delta.byteswap()
        block = delta.tobytes()
        raw[start:end] = b''.join(block[c*width+b::stride]
                                  for b in range(width) for c in range(channels))
    raw[:4] = b'CSM1'
    out = BytesIO()
    with gzip.GzipFile(fileobj=out, mode='wb', compresslevel=6, mtime=0) as writer:
        writer.write(raw)
    return out.getvalue()


def pack_models(media):
    media.update({name: pack_model(media[name.replace('-packed.bin', '.bin')])
                  for name in sorted(PACKED_MODELS)})
