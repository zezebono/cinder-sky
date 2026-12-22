"""Print HUD Path2D data projected from Cinder Sky's local GLBs (NumPy + Shapely)."""
import json
from pathlib import Path
from struct import unpack_from

import numpy as np
import shapely as sh
from shapely.affinity import scale as reflect

MODELS = Path(__file__).resolve().parents[1] / "public" / "models"


def meshes(jet):
    data = (MODELS / (jet + ".glb")).read_bytes()
    end = 20 + unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:end])

    def read(key):
        a = gltf["accessors"][key]
        v = gltf["bufferViews"][a["bufferView"]]
        offset = end + 8 + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        dtype = {5126: "<f4", 5123: "<u2", 5125: "<u4"}[a["componentType"]]
        n = 3 if a["type"] == "VEC3" else 1
        assert v.get("byteStride", n * np.dtype(dtype).itemsize) == n * np.dtype(dtype).itemsize
        return np.frombuffer(data, dtype, a["count"] * n, offset).reshape(-1, 3)

    for node in gltf["nodes"]:
        assert not set(node).intersection(("rotation", "translation", "scale", "matrix"))
        prim = gltf["meshes"][node["mesh"]]["primitives"][0]
        yield node["name"], read(prim["attributes"]["POSITION"]).astype(float), read(prim["indices"])


def components(verts, faces):
    # Rejoin duplicated vertices at UV seams before finding the skin islands.
    points, inv = np.unique(verts.round(4), axis=0, return_inverse=True)
    triangles = inv[faces]
    parent = np.arange(len(points))
    while True:
        lo = parent[triangles].min(axis=1)
        changed = parent.copy()
        for column in triangles.T:
            np.minimum.at(changed, parent[column], lo)
        changed = changed[changed]
        if np.array_equal(changed, parent):
            break
        parent = changed
    ids = parent[triangles[:, 0]]
    for key in np.unique(ids):
        subset = faces[ids == key]
        yield verts[subset]


def project(faces, scale, center):
    # Only the rim of a projected patch contributes to its outline. Discard
    # interior edges shared by two upward-facing triangles before polygonising.
    tri = faces[:, :, [0, 2]]
    tri[:, :, 1] -= center
    points, inv = np.unique((tri * scale).round(3).reshape(-1, 2), axis=0, return_inverse=True)
    triangles = inv.reshape(-1, 3)
    a, b, c = points[triangles].transpose(1, 0, 2)
    top = triangles[(b[:, 0]-a[:, 0])*(c[:, 1]-a[:, 1]) < (b[:, 1]-a[:, 1])*(c[:, 0]-a[:, 0])]
    edges = top[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2)
    edges, count = np.unique(np.sort(edges, axis=1), axis=0, return_counts=True)
    lines = sh.linestrings(points[edges[count % 2 == 1]])
    return sh.union_all(sh.get_parts(sh.polygonize(sh.get_parts(sh.node(sh.multilinestrings(lines))))))


def trace(jet):
    parts = {name: (v, f) for name, v, f in meshes(jet)}
    z = np.concatenate([v[:, 2] for v, f in parts.values()])
    scale, center = 128 / np.ptp(z), (z.min()+z.max())/2
    groups = {}
    for island in components(*parts["Monocoque"]):
        if len(island) < 50:
            continue
        x, y, _ = island.max(axis=(0, 1))
        left, _, front = island.min(axis=(0, 1))
        if front < -8:
            label = "body"
        elif max(abs(x), abs(left)) > 5:
            label = "wings"
        elif y > 1.8:
            label = "fins"
        else:
            label = "sides"
        groups.setdefault(label, []).append(project(island, scale, center))
    for name, (v, f) in parts.items():
        if name == "Crown glass":
            label = "glass"
        elif name.startswith("Titanium"):
            label = "aft"
        elif name.endswith(" flap"):
            label = "flaps"
        elif name.endswith("Swing tail"):
            label = "tail"
        elif name.endswith("Fin tab"):
            label = "fins"
        else:
            continue
        groups.setdefault(label, []).append(project(v[f], scale, center))
    layers = {key: sh.union_all(polys) for key, polys in groups.items()}
    layers["skin"] = sh.union_all(list(layers.values()))
    # Project the raised spine at the top of each model's shoulder.
    vertices, triangles = parts["Monocoque"]
    top = vertices[triangles]
    ridge = project(top[top[:, :, 1].mean(axis=1) > (.73 if jet == "f22" else .38)], scale, center)
    layers["ridge"] = sh.Polygon(max(sh.get_parts(ridge), key=lambda part: part.area).exterior)
    return layers


def path(poly, detail):
    # Join subpixel seams, then simplify one half and mirror its vertices.
    radius = 1.1 if detail in ("skin", "aft") else .44
    tidy = poly.buffer(radius, join_style="mitre").buffer(-radius, join_style="mitre")
    half = tidy.intersection(sh.box(0, -90, 90, 90))
    half = half.simplify(.56 if detail in ("glass", "skin") else 1.)
    half = sh.transform(half, lambda p: np.where(abs(p) < (.58, 0), 0, p))
    full = half.union(reflect(half, xfact=-1, origin=(0, 0)))
    result = []
    for item in sh.get_parts(full):
        if item.area < 9:
            continue
        line = item.simplify(.32).exterior
        result.append("M" + " ".join(f"{round(x,1):g} {round(y,1):g}" for x,y in line.coords[:-1]) + "Z")
    return "".join(result).replace("-0 ", "0 ")


if __name__ == "__main__":
    print("// Top views of the game's GLBs, baked by web/alpine/draw_icons.py.")
    print("const silhouettes=[")
    for jet in ("f22", "su57"):
        layers = trace(jet)
        print("  { // "+jet)
        for key in ("skin", "body", "ridge", "glass", "fins", "flaps", "aft"):
            print(f"    {key}:new Path2D('{path(layers[key],key)}'),")
        print("  }," if jet == "f22" else "  }")
    print("]")
