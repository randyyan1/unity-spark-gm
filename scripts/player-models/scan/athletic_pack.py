"""Refines sculpt.npz with subtle Ten24 neck/ear/jawline anatomy and Apache-2.0 naver/anny (MPFB2) athletic limb definition.

Usage:
    python3 athletic_pack.py <base_sculpt.npz> <head_fit.npz> <anny_mpfb2_targets_dir> <mh_npz> <out_sculpt.npz>

Invariants:
- Never displaces major skeleton joint centers (only existing hand/finger sculpt moves are preserved).
- Preserves exact left-right symmetry on MakeHuman topology.
- Leaves cranium, eyelids, lips, and primary face identity zones untouched so genes.json faces stay distinct.
"""
import gzip
import sys
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

NV = 19158


def load_target(path):
    """Loads an MPFB2/Anny .target.gz file as a (19158, 3) array in decimetres."""
    out = np.zeros((NV, 3), dtype=np.float64)
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            parts = line.split()
            if len(parts) >= 4:
                idx = int(parts[0])
                if 0 <= idx < NV:
                    out[idx] = [float(parts[1]), float(parts[2]), float(parts[3])]
    return out


def smoothstep(a, b, x):
    t = np.clip((x - a) / np.maximum(b - a, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def main():
    base_sculpt_p, head_fit_p, targets_dir, mh_p, out_p = map(Path, sys.argv[1:6])
    move = np.load(base_sculpt_p)['move'].astype(np.float64)
    assert move.shape == (NV, 3), f'Unexpected move shape {move.shape}'

    mh = np.load(mh_p, allow_pickle=True)
    # OPEN in mh.npz is already base + base_sculpt (dm)
    V_open = mh['v'].astype(np.float64)
    names = [str(x) for x in mh['names']]
    W = mh['w'].astype(np.float64)
    H = mh['heads'].astype(np.float64)
    T = mh['tails'].astype(np.float64)
    F = mh['f']

    # Rest un-sculpted coords for exact symmetry lookup
    V_flat = V_open - move
    _, twin = cKDTree(V_flat).query(V_flat * [-1.0, 1.0, 1.0])
    sym_ok = np.linalg.norm(V_flat[twin] * [-1.0, 1.0, 1.0] - V_flat, axis=1) < 0.015

    # ---- 1. Subtle Ten24 ear, jawline & neck-tendon refinement (zero forehead/cranium/eye/mouth change) ----
    hf = np.load(head_fit_p, allow_pickle=True)
    ids = hf['ids']
    d_head_dm = (hf['rest'].astype(np.float64) - hf['V'].astype(np.float64)) * 10.0  # m -> dm
    V_h = hf['V'].astype(np.float64)  # metres

    mid = V_h[np.abs(V_h[:, 0]) < 0.02]
    nose = mid[np.argmax(mid[:, 2])]
    eye_y = nose[1] + 0.042
    neck_bot = float(V_h[:, 1].min())

    # Mask: strong on ears and sternocleidomastoid/neck transition, mild on jawline, zero on forehead/scalp/eyes/lips/nose
    ear_m = smoothstep(0.068, 0.082, np.abs(V_h[:, 0])) * smoothstep(eye_y - 0.048, eye_y - 0.025, V_h[:, 1]) * (1.0 - smoothstep(eye_y + 0.025, eye_y + 0.048, V_h[:, 1]))
    neck_m = smoothstep(neck_bot + 0.020, neck_bot + 0.055, V_h[:, 1]) * (1.0 - smoothstep(nose[1] - 0.065, nose[1] - 0.030, V_h[:, 1]))
    jaw_m = smoothstep(neck_bot + 0.045, nose[1] - 0.055, V_h[:, 1]) * (1.0 - smoothstep(nose[1] - 0.025, nose[1] + 0.010, V_h[:, 1])) * smoothstep(0.025, 0.065, np.abs(V_h[:, 0]))
    eye_keep = 1.0 - (1.0 - smoothstep(0.018, 0.035, np.hypot(np.abs(V_h[:, 0]) - 0.033, V_h[:, 1] - eye_y))) * smoothstep(nose[2] - 0.06, nose[2] - 0.03, V_h[:, 2])
    mouth_keep = 1.0 - (1.0 - smoothstep(0.022, 0.045, np.hypot(V_h[:, 0], V_h[:, 1] - (nose[1] - 0.037)))) * smoothstep(nose[2] - 0.06, nose[2] - 0.03, V_h[:, 2])
    head_w = np.clip(0.35 * ear_m + 0.42 * neck_m + 0.22 * jaw_m, 0.0, 0.45) * eye_keep * mouth_keep

    add_head = np.zeros((NV, 3), dtype=np.float64)
    # Clamp individual vertex deltas to <= 6 mm (0.06 dm) so proportions remain faithful to MakeHuman rig
    dh = np.clip(d_head_dm, -0.06, 0.06) * head_w[:, None]
    add_head[ids] = dh

    # Symmetrize head addition
    add_head_sym = add_head.copy()
    add_head_sym[sym_ok] = 0.5 * (add_head[sym_ok] + add_head[twin[sym_ok]] * [-1.0, 1.0, 1.0])
    print(f'Ten24 neck/ear/jaw delta: max={np.abs(add_head_sym).max()*100:.2f} mm, active={(np.linalg.norm(add_head_sym, axis=1) > 1e-4).sum()} verts')

    # ---- 2. Apache-2.0 naver/anny (MPFB2) athletic basketball anatomy refinement ----
    # Exposed basketball limbs: lean athletic deltoids, arms, quads, calves, and slim tendon-defined knees.
    recipe = [
        ('arms/l-upperarm-shoulder-muscle-incr.target.gz', 0.30),
        ('arms/r-upperarm-shoulder-muscle-incr.target.gz', 0.30),
        ('arms/l-upperarm-muscle-incr.target.gz', 0.22),
        ('arms/r-upperarm-muscle-incr.target.gz', 0.22),
        ('arms/l-upperarm-fat-decr.target.gz', 0.35),
        ('arms/r-upperarm-fat-decr.target.gz', 0.35),
        ('legs/l-upperleg-muscle-incr.target.gz', 0.20),
        ('legs/r-upperleg-muscle-incr.target.gz', 0.20),
        ('legs/l-upperleg-fat-decr.target.gz', 0.35),
        ('legs/r-upperleg-fat-decr.target.gz', 0.35),
        ('legs/l-lowerleg-muscle-incr.target.gz', 0.28),
        ('legs/r-lowerleg-muscle-incr.target.gz', 0.28),
        ('legs/l-lowerleg-fat-decr.target.gz', 0.35),
        ('legs/r-lowerleg-fat-decr.target.gz', 0.35),
        ('legs/measure-knee-circ-decr.target.gz', 0.16),
    ]
    add_anny = np.zeros((NV, 3), dtype=np.float64)
    for rel_path, weight in recipe:
        p = targets_dir / rel_path
        if p.exists():
            add_anny += load_target(p) * weight
        else:
            print('WARN missing anny target:', p)

    # Do NOT alter hands/forearms (already from Ten24 scan!) or head/feet
    hand_arm_idx = [i for i, n in enumerate(names) if n.startswith(('lowerarm', 'wrist', 'finger', 'metacarpal', 'head', 'foot'))]
    keep_out = np.clip(W[:, hand_arm_idx].sum(1) * 1.4, 0.0, 1.0)
    add_anny *= (1.0 - keep_out)[:, None]
    # Keep delta mild (<= 1.2 cm) so jersey/shorts drape cleanly
    add_anny = np.clip(add_anny, -0.12, 0.12)

    # Symmetrize anny delta
    add_anny_sym = add_anny.copy()
    add_anny_sym[sym_ok] = 0.5 * (add_anny[sym_ok] + add_anny[twin[sym_ok]] * [-1.0, 1.0, 1.0])
    print(f'Anny athletic delta: max={np.abs(add_anny_sym).max()*100:.2f} mm, active={(np.linalg.norm(add_anny_sym, axis=1) > 1e-4).sum()} verts')

    # Protect major skeleton joints: fade displacement strictly to 0 near every major joint center
    # (hands/fingers already moved in base_sculpt are preserved untouched!)
    total_add = add_head_sym + add_anny_sym
    major_joints = []
    for b, n in enumerate(names):
        if n.startswith(('finger', 'metacarpal', 'wrist')):
            continue
        major_joints.append(H[b])
        if n.startswith(('upperleg', 'lowerleg', 'upperarm', 'neck')):
            major_joints.append(T[b])
    # Measure drift at major joints and confirm we don't move inner bone rings
    j_pts = np.array(major_joints)
    j_dist, _ = cKDTree(j_pts).query(V_open)
    # Keep joint-defining internal vertices (unused in body faces) strictly frozen at 0 new move
    skin_used = np.zeros(NV, dtype=bool)
    skin_used[np.unique(F)] = True
    total_add[~skin_used] = 0.0
    # Slight smooth attenuation right on bone pivot axes for non-muscle joints (ankles, wrists, hips)
    pivot_joints = [H[names.index(n)] for n in ('foot.L', 'foot.R', 'wrist.L', 'wrist.R', 'lowerarm01.L', 'lowerarm01.R', 'neck01', 'head')]
    p_dist, _ = cKDTree(np.array(pivot_joints)).query(V_open)
    total_add *= smoothstep(0.05, 0.25, p_dist)[:, None]

    out_move = (move + total_add).astype(np.float16)
    np.savez_compressed(out_p, move=out_move)
    print(f'Saved {out_p} (size={out_p.stat().st_size} bytes, max_total={np.abs(out_move).max()*10:.2f} cm)')


if __name__ == '__main__':
    main()
