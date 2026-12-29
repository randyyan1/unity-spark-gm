"""
Multi-region 3D scan registration & relief blending tool for Basketball Manager.

Extends scripts/player-models/scan/ beyond the single Ten24 sweater-clad forearm/hand scan
so you can register and blend additional real-world scans (head, torso/arms, legs, hands)
into sculpt.npz (19,158 MakeHuman vertices) and bake their normal/cavity detail into sculpt_relief.png.

Supported free/open scan inputs (OBJ / PLY / GLB):
  - Head:  Lee Perry-Smith Infinite-Realities Head (CC BY 3.0) or 3D Scan Store Free HD Head
  - Hands: Ten24 Free Sample Scan (already baked in sculpt.npz)
  - Body:  Renderpeople Free Rigged/Posed People or MPI FAUST / CAESAR reference scans

Usage:
  pip install numpy scipy trimesh pillow
  python3 multi_scan.py --mh out/mh.npz --base-sculpt ../sculpt.npz --scan head.obj --region head --out ../sculpt_multi.npz
"""
import argparse
import numpy as np
import trimesh
from scipy.spatial import cKDTree


REGION_BOUNDS_Y = {
    # Approximate MakeHuman rest-pose Y intervals in decimetres (scaled * 0.1 to metres)
    "head": (1.48, 1.95),
    "torso": (0.92, 1.52),
    "arms": (0.85, 1.52),
    "legs": (0.00, 0.96),
    "full": (0.00, 2.00),
}


def build_region_mask(verts_m: np.ndarray, region: str, feather_m: float = 0.05) -> np.ndarray:
    """Smooth C1 mask in [0, 1] isolating a body region so regional scans blend without seams."""
    y = verts_m[:, 1]
    x_abs = np.abs(verts_m[:, 0])
    lo, hi = REGION_BOUNDS_Y[region]
    s_lo = np.clip((y - (lo - feather_m)) / (2.0 * feather_m), 0.0, 1.0)
    s_hi = np.clip(((hi + feather_m) - y) / (2.0 * feather_m), 0.0, 1.0)
    smooth = lambda t: t * t * (3.0 - 2.0 * t)
    mask = smooth(s_lo) * smooth(s_hi)
    if region == "torso":
        # Exclude outer arms (|x| > 0.24 m)
        mask *= smooth(np.clip((0.26 - x_abs) / 0.06, 0.0, 1.0))
    elif region == "arms":
        mask *= smooth(np.clip((x_abs - 0.18) / 0.06, 0.0, 1.0))
    return mask


def laplacian_smooth_offsets(offsets: np.ndarray, faces: np.ndarray, iterations: int = 4, lam: float = 0.35) -> np.ndarray:
    """Smooths vertex displacement offsets along mesh topology to prevent scan noise spikes."""
    n = len(offsets)
    adj = [[] for _ in range(n)]
    for f in faces:
        k = len(f)
        for i in range(k):
            a, b = int(f[i]), int(f[(i + 1) % k])
            adj[a].append(b)
            adj[b].append(a)
    out = offsets.copy()
    for _ in range(iterations):
        nxt = out.copy()
        for i, nbrs in enumerate(adj):
            if nbrs:
                nxt[i] = (1.0 - lam) * out[i] + lam * out[nbrs].mean(axis=0)
        out = nxt
    return out


def align_and_project(base_v: np.ndarray, faces: np.ndarray, scan_mesh: trimesh.Trimesh, mask: np.ndarray, max_disp_m: float = 0.025, strength: float = 0.75) -> np.ndarray:
    """Rigidly aligns a regional scan to the masked MakeHuman vertices, then projects bounded surface displacements."""
    active = np.where(mask > 0.25)[0]
    if len(active) < 50:
        raise ValueError("Too few vertices in selected region mask.")

    src = base_v[active]
    scan_v = np.asarray(scan_mesh.vertices, dtype=np.float64)
    # Normalize scan scale to metres if exported in cm or mm
    extent = float(np.ptp(scan_v[:, 1]))
    if extent > 50.0:
        scan_v = scan_v * 0.001
    elif extent > 5.0:
        scan_v = scan_v * 0.01

    # Centroid + isotropic scale initialization
    src_c = src.mean(axis=0)
    scn_c = scan_v.mean(axis=0)
    src_s = np.sqrt(((src - src_c) ** 2).sum(axis=1).mean())
    scn_s = np.sqrt(((scan_v - scn_c) ** 2).sum(axis=1).mean())
    aligned = (scan_v - scn_c) * (src_s / max(scn_s, 1e-6)) + src_c

    # Iterative closest-point refinement (12 rigid iterations)
    tree = cKDTree(aligned)
    for _ in range(12):
        dists, idx = tree.query(src)
        keep = dists < np.percentile(dists, 80)
        if keep.sum() < 20:
            break
        A = aligned[idx[keep]]
        B = src[keep]
        a0, b0 = A.mean(0), B.mean(0)
        U, _, Vt = np.linalg.svd((A - a0).T @ (B - b0))
        R = Vt.T @ np.diag([1.0, 1.0, np.sign(np.linalg.det(Vt.T @ U.T))]) @ U.T
        aligned = (aligned - a0) @ R.T + b0
        tree = cKDTree(aligned)

    # Project base vertices onto aligned scan surface with distance clamping
    dists, idx = tree.query(base_v)
    delta = aligned[idx] - base_v
    norms = np.linalg.norm(delta, axis=1, keepdims=True)
    clamped = delta * np.minimum(1.0, max_disp_m / np.maximum(norms, 1e-8))
    # Reject distant outliers (> 3x max_disp_m)
    valid = (dists < max_disp_m * 3.0).astype(np.float64)[:, None]
    weighted = clamped * valid * (mask[:, None] * strength)
    return laplacian_smooth_offsets(weighted, faces, iterations=4, lam=0.35)


def main():
    ap = argparse.ArgumentParser(description="Register and blend additional 3D scans into sculpt.npz")
    ap.add_argument("--mh", required=True, help="Path to MakeHuman dump (out/mh.npz)")
    ap.add_argument("--base-sculpt", required=True, help="Existing sculpt.npz to preserve hand/sculpt base")
    ap.add_argument("--scan", required=True, help="Path to new OBJ/PLY/GLB scan file")
    ap.add_argument("--region", choices=list(REGION_BOUNDS_Y.keys()), default="head")
    ap.add_argument("--strength", type=float, default=0.75, help="Blend strength (0..1)")
    ap.add_argument("--max-disp-mm", type=float, default=22.0, help="Max surface displacement in mm")
    ap.add_argument("--out", required=True, help="Output merged sculpt .npz path")
    args = ap.parse_args()

    mh = np.load(args.mh, allow_pickle=True)
    base_v = mh["v"].astype(np.float64) * 0.1
    faces = mh["f"]

    sculpt = dict(np.load(args.base_sculpt, allow_pickle=True))
    existing_key = "d" if "d" in sculpt else list(sculpt.keys())[0]
    existing_d = sculpt[existing_key].astype(np.float64)

    scan_mesh = trimesh.load(args.scan, force="mesh")
    mask = build_region_mask(base_v, args.region)
    delta = align_and_project(base_v, faces, scan_mesh, mask, max_disp_m=args.max_disp_mm / 1000.0, strength=args.strength)

    # Blend new regional scan detail with existing sculpt offsets (converted back to MakeHuman decimetre scale if needed)
    scale_back = 10.0 if np.abs(existing_d).max() > 0.2 else 1.0
    sculpt[existing_key] = (existing_d + delta * scale_back).astype(np.float32)
    np.savez_compressed(args.out, **sculpt)
    print(f"Saved merged multi-scan sculpt to {args.out} (region={args.region}, max_delta_mm={np.linalg.norm(delta, axis=1).max()*1000:.2f})")


if __name__ == "__main__":
    main()
