#!/usr/bin/env python3
"""Makes the desktop icons from the web app's own icon. Run by hand on a Mac (uses sips and iconutil); the results are
committed. Python standard library only."""

import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "web/public/icons/icon-512.png"
OUT = ROOT / "desktop/src-tauri/icons"


def read_png(path):
    data = path.read_bytes()
    pos, idat, head = 8, b"", None
    while pos < len(data):
        length, kind = struct.unpack(">I4s", data[pos : pos + 8])
        body = data[pos + 8 : pos + 8 + length]
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            idat += body
        pos += 12 + length
    width, height, depth, colour, _, _, interlace = head
    if depth != 8 or colour not in (2, 6) or interlace:
        sys.exit(f"make_icons: unexpected PNG kind in {path}")
    bpp = 3 if colour == 2 else 4
    raw, stride = zlib.decompress(idat), width * bpp
    rows, prev = [], bytearray(stride)
    for y in range(height):
        start = y * (stride + 1)
        kind, line = raw[start], bytearray(raw[start + 1 : start + 1 + stride])
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0
            b, c = prev[x], prev[x - bpp] if x >= bpp else 0
            if kind == 1:
                add = a
            elif kind == 2:
                add = b
            elif kind == 3:
                add = (a + b) // 2
            elif kind == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                add = a if pa <= pb and pa <= pc else b if pb <= pc else c
            else:
                add = 0
            line[x] = (line[x] + add) & 255
        rows.append([tuple(line[i : i + 3]) + ((line[i + 3],) if bpp == 4 else (255,)) for i in range(0, stride, bpp)])
        prev = line
    return rows


def png_bytes(rows):
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    size = len(rows)
    raw = b"".join(b"\0" + bytes(v for pixel in row for v in pixel) for row in rows)
    head = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def coverage(x, y, size, radius):
    """How much of pixel (x, y) is inside a rounded square: 0 to 1, sampled 4x4."""
    if radius <= x < size - radius - 1 or radius <= y < size - radius - 1:
        return 1.0
    hit = 0
    for i in range(4):
        for j in range(4):
            px, py = x + (i + 0.5) / 4, y + (j + 0.5) / 4
            dx = max(radius - px, px - (size - radius), 0)
            dy = max(radius - py, py - (size - radius), 0)
            hit += dx * dx + dy * dy <= radius * radius
    return hit / 16


def icon(size, tmp, mac=False):
    """A rounded tile of `size`. The Mac one sits inside the margin of Apple's icon grid."""
    tile = round(size * 824 / 1024) if mac else size
    scaled = tmp / f"s{tile}.png"
    subprocess.run(["sips", "-z", str(tile), str(tile), str(SOURCE), "--out", str(scaled)], check=True, capture_output=True)
    rows = read_png(scaled)
    radius = tile * 0.225
    edge = (size - tile) // 2
    clear = (0, 0, 0, 0)
    out = [[clear] * size for _ in range(size)]
    for y, row in enumerate(rows):
        for x, (r, g, b, a) in enumerate(row):
            out[y + edge][x + edge] = (r, g, b, round(a * coverage(x, y, tile, radius)))
    return png_bytes(out)


def ico(images):
    head = struct.pack("<HHH", 0, 1, len(images))
    offset, entries, blobs = 6 + 16 * len(images), b"", b""
    for size, data in images:
        entries += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
        blobs += data
    return head + entries + blobs


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as raw:
        tmp = Path(raw)
        for name, size in [("32x32.png", 32), ("128x128.png", 128), ("128x128@2x.png", 256), ("icon.png", 512)]:
            (OUT / name).write_bytes(icon(size, tmp))
        (OUT / "icon.ico").write_bytes(ico([(s, icon(s, tmp)) for s in (16, 24, 32, 48, 64, 256)]))
        iconset = tmp / "icon.iconset"
        iconset.mkdir()
        for base in (16, 32, 128, 256, 512):
            for scale in (1, 2):
                suffix = "@2x" if scale == 2 else ""
                (iconset / f"icon_{base}x{base}{suffix}.png").write_bytes(icon(base * scale, tmp, mac=True))
        subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(OUT / "icon.icns")], check=True)
    print(f"make_icons: wrote {', '.join(sorted(p.name for p in OUT.iterdir()))}")


if __name__ == "__main__":
    main()
