"""Lossless transfer format for the hosted lake terrain from web/alpine/bake.py."""
import struct
import zlib

SIDE = 2048


def rgb_rows(png, width, height):
    """Yield RGB scanlines from the unprofiled, non-interlaced RGB8 source assets."""
    header = struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)
    if not png.startswith(b'\x89PNG\r\n\x1a\n'):
        raise ValueError('Expected a PNG')
    offset = 8
    compressed = bytearray()
    while True:
        size, name = struct.unpack_from('>I4s', png, offset)
        end = offset + 8 + size
        if zlib.crc32(png[offset+4:end]) != struct.unpack_from('>I', png, end)[0]:
            raise ValueError('Invalid PNG checksum')
        chunk = png[offset+8:end]
        if offset == 8:
            if name != b'IHDR' or chunk != header:
                raise ValueError('Unexpected PNG size or pixel format')
        elif name == b'IDAT':
            compressed.extend(chunk)
        elif name == b'pHYs':
            pass  # Physical print size is irrelevant to texture samples.
        elif name == b'IEND' and not size and end+4 == len(png):
            break
        else:
            raise ValueError(f'Unexpected PNG chunk {name!r}')
        offset = end+4
    stride = width * 3 + 1
    data = zlib.decompress(compressed)
    if len(data) != height * stride:
        raise ValueError('Incorrect PNG scanline length')
    above = bytearray(3 * width + 3)
    for start in range(0, len(data), stride):
        kind = data[start]
        if kind > 4:
            raise ValueError('Unknown PNG row filter')
        row = bytearray(3)
        row.extend(data[start+1:start+stride])
        if kind:
            for i in range(3, len(row)):
                a, b = row[i-3], above[i]
                if kind == 4:  # PNG Paeth, with ties resolved left, up, diagonal.
                    c = above[i-3]
                    pa, pb, pc = abs(b-c), abs(a-c), abs(a+b-2*c)
                    predict = a if pa <= pb and pa <= pc else b if pb <= pc else c
                else:
                    predict = a if kind == 1 else b if kind == 2 else (a+b)//2
                row[i] = (row[i] + predict) & 255
        yield row[3:]
        above = row


def pack_terrain(media):
    """Keep the PNG fallback and gzip the low and high bytes of 16-bit residuals."""
    count = SIDE * SIDE
    planes = bytearray(count * 2)
    above = (0,) * SIDE
    index = 0
    for rgb in rgb_rows(media['alpine/relief.png'], SIDE, SIDE):
        if any(rgb[2::3]):
            raise ValueError('Unexpected blue data in the two-channel elevation map')
        del rgb[2::3]
        row = struct.unpack(f'>{SIDE}H', rgb)
        previous = 0
        for value, top in zip(row, above):
            # Residual = value - left - top + upper left, modulo 2^16.
            vertical = value - top
            delta = ((vertical - previous + 32768) & 65535) - 32768
            previous = vertical
            code = (delta << 1) ^ (delta >> 15)
            planes[index] = code & 255
            planes[index+count] = code >> 8
            index += 1
        above = row
    # The upper plane is mostly runs of zeroes. Keep the gzip envelope (31)
    # so DecompressionStream also verifies the payload CRC.
    codec = zlib.compressobj(level=9, wbits=31, memLevel=9, strategy=zlib.Z_RLE)
    media['alpine/relief-packed.bin'] = codec.compress(b'DEM1' + planes) + codec.flush()
