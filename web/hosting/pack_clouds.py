"""Build small first-flight volumes from the original eight-slice-wide atlases."""
import struct
import zlib

if __package__:
    from .pack_terrain import rgb_rows
else:
    from pack_terrain import rgb_rows

VOLUMES = {'volume': (128, 64), 'erosion': (96, 96)}
PACKED_CLOUDS = {f'sky/{name}-preview.png' for name in VOLUMES}


def _chunk(kind, data):
    body = kind + data
    return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body))


def _preview(png, size, depth):
    # Each source slice is a square in an 8-column atlas. Average 2x2x2
    # neighbours in the volume, so the edges never bleed into another tile.
    rows = list(rgb_rows(png, size * 8, size * depth // 8))
    width, height = size * 4, size * depth // 32
    tile = size * 3
    # Six bits per channel for the preview only. Keep the endpoints exact.
    levels = bytes(round(round(x * 63 / 255) * 255 / 63) for x in range(256))
    pixels = bytearray()
    for first in range(0, depth, 16):
        for z in range(0, size, 2):
            pixels.append(0)  # PNG filter None
            for y in range(first, first + 16, 2):
                row = y // 8 * size + z
                a, b = rows[row], rows[row+1]
                left = y % 8 * tile
                for x in range(left, left + tile, 6):
                    for i in (x, x+1, x+2):
                        j = i + tile
                        total = a[i] + a[i+3] + b[i] + b[i+3] + a[j] + a[j+3] + b[j] + b[j+3]
                        pixels.append(levels[(total + 4) // 8])
    header = struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n' + _chunk(b'IHDR', header) +
            _chunk(b'IDAT', zlib.compress(pixels, 6)) + _chunk(b'IEND', b''))


def pack_clouds(media):
    for name, (size, depth) in VOLUMES.items():
        media[f'sky/{name}-preview.png'] = _preview(media[f'sky/{name}.png'], size, depth)
