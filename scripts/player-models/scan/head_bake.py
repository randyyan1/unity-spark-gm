"""Bakes Ten24's 16K facial skin chromophore ratios and pore/crease relief onto MakeHuman's head UV crop.

Usage:
    python3 head_bake.py <l5.npz> <Colour_16k.jpg> <out_dir> <player_models_dir>

Outputs (inside <player_models_dir>):
    head_relief.png   752x1408 RGB (normal x, normal y, cavity openness) matching CROP=(1296, 352, 2048, 1760)
    head_skin.png     1504x1408 RGBA (light skin ratios left, dark skin ratios right, alpha blend mask)
And writes a diagnostic preview <out_dir>/head_bake.png.
"""
import sys
from pathlib import Path

import numpy as np
import scipy.sparse as sp
import trimesh
from PIL import Image
from scipy import ndimage as nd

Image.MAX_IMAGE_PIXELS = None

CROP = (1296, 352, 2048, 1760)  # x0, y0, x1, y1 -> 752 x 1408


def smoothstep(a, b, x):
    t = np.clip((x - a) / np.maximum(b - a, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def g_norm(arr, mask, sigma):
    w = nd.gaussian_filter(mask.astype(float), sigma)
    return nd.gaussian_filter(arr * mask, sigma) / np.maximum(w, 1e-5)


def main():
    scan_path, tex_path, out_dir, pm_dir = map(Path, sys.argv[1:5])
    x0, y0, x1, y1 = CROP
    W, H = x1 - x0, y1 - y0  # 752 x 1408

    z = np.load(out_dir / 'head_fit.npz', allow_pickle=True)
    x = z['x'].astype(float)
    V = z['V'].astype(float)
    Q = z['Q']
    ids = z['ids']
    inner = z['inner']
    good_v = z['good']

    u = np.load(out_dir / 'uv.npz')
    FV, FU, UV = u['fv'], u['fuv'], u['uv'].astype(float)
    inv = np.full(20000, -1, dtype=int)
    inv[ids] = np.arange(len(ids))
    k = (inv[FV] >= 0).all(1)
    fq = inv[FV[k]]
    fu = FU[k]
    tri = np.concatenate([fq[:, [0, 1, 2]], fq[:, [0, 2, 3]]])
    tu = np.concatenate([fu[:, [0, 1, 2]], fu[:, [0, 2, 3]]])

    px_full = UV * [2048.0, -2048.0] + [0.0, 2048.0]
    px = px_full - [x0, y0]
    cen = px[tu].mean(1)
    # Keep triangles lying inside the head crop (exclude inner cavity triangles)
    in_crop = (
        (cen[:, 0] > -20) & (cen[:, 0] < W + 20)
        & (cen[:, 1] > -20) & (cen[:, 1] < H + 20)
        & (~inner[tri].any(1))
    )
    faces = np.nonzero(in_crop)[0]
    print(f'MH head tris in crop: {len(faces)} / {len(tri)}')

    mh_mesh = trimesh.Trimesh(x, tri, process=False)
    vn = np.array(mh_mesh.vertex_normals)

    # Extract Ten24 high-res head/neck piece around fitted head bbox
    d = np.load(scan_path)
    lo = x.min(0) - 0.025
    hi = x.max(0) + 0.025
    inb = ((d['v'] > lo) & (d['v'] < hi)).all(1)
    fk = inb[d['f']].all(1)
    f_sub = d['f'][fk]
    ft_sub = d['ft'][fk]
    uu, q = np.unique(f_sub, return_inverse=True)
    v = d['v'][uu]
    q = q.reshape(-1, 4)
    t_uv = d['t']
    T = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    TT = np.concatenate([ft_sub[:, [0, 1, 2]], ft_sub[:, [0, 2, 3]]])
    m = trimesh.Trimesh(v, T, process=False)
    n = np.array(m.vertex_normals)
    print(f'Ten24 l5 head piece: {len(v)} verts, {len(T)} tris', flush=True)

    # Multi-scale Laplacian hollows (fine wrinkles, ear concha, nostril rim, brow ridge)
    e = m.edges_unique
    A = sp.coo_matrix(
        (np.ones(len(e) * 2, dtype=np.float32), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])),
        (len(v), len(v)),
    ).tocsr()
    deg = np.maximum(np.asarray(A.sum(1)).ravel(), 1.0)
    A = sp.diags(1.0 / deg) @ A
    p_sm = v.copy()
    hol = np.zeros(len(v), dtype=np.float64)
    for i in range(1, 141):
        p_sm = p_sm + (A @ p_sm - p_sm) * 0.9
        if i in (8, 35, 140):
            hol += ((v - p_sm) * n).sum(1)

    print('Loading 16K texture...', flush=True)
    tex = np.asarray(Image.open(tex_path).convert('RGB'))
    N_ = tex.shape[0]
    lin_lut = (np.arange(256) / 255.0) ** 2.2

    # Rasterize MH UV pixels -> 3D rays (P0, N0, tangent frame)
    P_, Nn, IJ, Fr, Y_rest, X_rest, Z_rest = [], [], [], [], [], [], []
    for g_idx in faces:
        a = tri[g_idx]
        c = px[tu[g_idx]]
        l_b = np.maximum(np.floor(c.min(0) - 1).astype(int), 0)
        h_b = np.minimum(np.ceil(c.max(0) + 1).astype(int), [W, H])
        gx, gy = np.meshgrid(np.arange(l_b[0], h_b[0]) + 0.5, np.arange(l_b[1], h_b[1]) + 0.5)
        D = (c[1, 0] - c[0, 0]) * (c[2, 1] - c[0, 1]) - (c[2, 0] - c[0, 0]) * (c[1, 1] - c[0, 1])
        if abs(D) < 1e-9 or not gx.size:
            continue
        s = ((gx - c[0, 0]) * (c[2, 1] - c[0, 1]) - (c[2, 0] - c[0, 0]) * (gy - c[0, 1])) / D
        r = ((c[1, 0] - c[0, 0]) * (gy - c[0, 1]) - (gx - c[0, 0]) * (c[1, 1] - c[0, 1])) / D
        ok = (s > -0.02) & (r > -0.02) & (s + r < 1.02)
        if not ok.any():
            continue
        iy, ii = np.nonzero(ok)
        s = s[ok][:, None]
        r = r[ok][:, None]
        b0 = 1.0 - s - r
        P_.append(x[a[0]] * b0 + x[a[1]] * s + x[a[2]] * r)
        vr = V[a[0]] * b0 + V[a[1]] * s + V[a[2]] * r
        X_rest.append(vr[:, 0])
        Y_rest.append(vr[:, 1])
        Z_rest.append(vr[:, 2])
        kv = vn[a[0]] * b0 + vn[a[1]] * s + vn[a[2]] * r
        Nn.append(kv / np.maximum(np.linalg.norm(kv, axis=1, keepdims=True), 1e-9))
        Fr.append((x[a[1]] - x[a[0]], x[a[2]] - x[a[0]], (c[1] - c[0]) * [1, -1], (c[2] - c[0]) * [1, -1], len(s)))
        IJ.append(np.stack([iy + l_b[1], ii + l_b[0]], 1))

    P0 = np.concatenate(P_)
    N0 = np.concatenate(Nn)
    IJ = np.concatenate(IJ)
    Xr = np.concatenate(X_rest)
    Yr = np.concatenate(Y_rest)
    Zr = np.concatenate(Z_rest)

    def rep(j):
        return np.concatenate([np.repeat(np.array(y[j])[None], y[4], 0) for y in Fr])

    e1, e2, U1, U2 = (rep(j) for j in range(4))
    c1, c2 = np.cross(e2, N0), np.cross(N0, e1)
    Tn = c1 * U1[:, :1] + c2 * U2[:, :1]
    B = c1 * U1[:, 1:] + c2 * U2[:, 1:]
    inv_len = 1.0 / np.sqrt(np.maximum((Tn * Tn).sum(1), (B * B).sum(1)).clip(min=1e-18))[:, None]
    Tn, B = Tn * inv_len, B * inv_len

    print(f'Raycasting {len(P0)} head texels against l5...', flush=True)
    best = np.full(len(P0), 9.0)
    nn = N0.copy()
    hl = np.zeros(len(P0))
    col = np.zeros((len(P0), 3))
    for sg in (1, -1):
        loc, ri, ti = m.ray.intersects_location(P0 + N0 * sg * 1e-5, N0 * sg, multiple_hits=False)
        ds = np.linalg.norm(loc - P0[ri], axis=1)
        bc = trimesh.triangles.points_to_barycentric(m.triangles[ti], loc)
        kv = (n[T[ti]] * bc[..., None]).sum(1)
        kv /= np.maximum(np.linalg.norm(kv, axis=1, keepdims=True), 1e-9)
        ok = (ds < best[ri]) & (ds < 0.008) & ((kv * N0[ri]).sum(1) > 0.25)
        i = ri[ok]
        best[i] = ds[ok]
        nn[i] = kv[ok]
        hl[i] = (hol[T[ti]] * bc).sum(1)[ok]
        w_uv = (t_uv[TT[ti]] * bc[..., None]).sum(1)[ok]
        X_px, Y_px = w_uv[:, 0] * N_ - 0.5, (1.0 - w_uv[:, 1]) * N_ - 0.5
        s_rgb = 0.0
        for ox in (-1.2, 0.0, 1.2):
            for oy in (-1.2, 0.0, 1.2):
                s_rgb = s_rgb + lin_lut[tex[np.clip(np.round(Y_px + oy).astype(int), 0, N_ - 1), np.clip(np.round(X_px + ox).astype(int), 0, N_ - 1)]]
        col[i] = s_rgb / 9.0

    miss = best > 8.0
    print(f'Raycast missed: {miss.mean():.2%}, mean dist: {best[~miss].mean()*1000:.2f} mm', flush=True)

    # Tangent-space slopes relative to fitted MH normals
    z_mat = np.linalg.solve(np.stack([Tn, B, N0], 2), nn[..., None])[..., 0]
    slopes = np.clip(z_mat[:, :2] / np.maximum(z_mat[:, 2:], 0.25), -2.0, 2.0)

    # Pack into image buffers
    buf = np.zeros((H, W, 7), dtype=np.float32)
    buf[IJ[:, 0], IJ[:, 1]] = np.concatenate([slopes, hl[:, None], col, (1.0 - miss[:, None].astype(float))], 1)
    xyz = np.full((H, W, 3), np.nan, dtype=np.float32)
    xyz[IJ[:, 0], IJ[:, 1]] = np.stack([Xr, Yr, Zr], 1)
    cov = np.zeros((H, W), dtype=bool)
    cov[IJ[:, 0], IJ[:, 1]] = True

    far, (iy_edt, ix_edt) = nd.distance_transform_edt(buf[..., 6] < 0.5, return_indices=True)
    # Valid rasterized pixels with real scan hits
    hit = buf[..., 6] > 0.5
    col_raw = buf[..., 3:6]
    lum_raw = col_raw @ np.array([0.30, 0.59, 0.11])

    # Identify bare skin vs dark scalp/eyebrow/stubble/nostril/sweater pixels on the baked sheet
    # Skin in linear RGB has R > B clearly and reasonable brightness
    is_skin_px = (
        hit
        & (col_raw[..., 0] > col_raw[..., 2] * 1.18)
        & (lum_raw > 0.045)
        & (lum_raw < 0.75)
    )
    # Estimate nose/brow/eye/mouth positions from rest MH coords
    mh_mid = V[np.abs(V[:, 0]) < 0.02]
    nose_p = mh_mid[np.argmax(mh_mid[:, 2])]
    yr, xr, zr = xyz[..., 1], xyz[..., 0], xyz[..., 2]
    neck_bot = float(V[:, 1].min())
    # Smoothly mask out:
    # 1) eyes & immediate lid margin (so procedural eyeballs/lashes stay crisp)
    eye_y = nose_p[1] + 0.042
    d_eye_l = np.hypot((xr - 0.032) / 0.019, (yr - eye_y) / 0.011)
    d_eye_r = np.hypot((xr + 0.032) / 0.019, (yr - eye_y) / 0.011)
    eye_mask = np.where(np.isfinite(zr) & (zr > nose_p[2] - 0.055), np.clip(1.0 - smoothstep(0.75, 1.35, np.minimum(d_eye_l, d_eye_r)), 0.0, 1.0), 0.0)
    # 2) brow hair band (so procedural brows never double-render over Ten24's real eyebrows)
    brow_y = eye_y + 0.021
    d_brow = np.minimum(np.hypot((xr - 0.033) / 0.029, (yr - brow_y) / 0.011), np.hypot((xr + 0.033) / 0.029, (yr - brow_y) / 0.011))
    brow_mask = np.where(np.isfinite(zr) & (zr > nose_p[2] - 0.052), np.clip(1.0 - smoothstep(0.65, 1.25, d_brow), 0.0, 1.0), 0.0)
    # 3) hairline / scalp (back of head and crown above forehead, preserving the entire front face!)
    scalp_top = smoothstep(eye_y + 0.050, eye_y + 0.084, yr + np.maximum(0.0, nose_p[2] - 0.03 - zr) * 0.72)
    scalp_back = (1.0 - smoothstep(nose_p[2] - 0.155, nose_p[2] - 0.115, zr)) * smoothstep(neck_bot + 0.09, neck_bot + 0.14, yr)
    scalp_est = np.where(np.isfinite(yr), np.maximum(scalp_top, scalp_back), 0.0)
    # 4) lip zone (preserve natural vermilion chromophore modulation without over-reddening dark skin)
    d_lip = np.hypot(xr / 0.031, (yr - (nose_p[1] - 0.037)) / 0.014)
    lip_mask = np.where(np.isfinite(zr) & (zr > nose_p[2] - 0.052), 1.0 - smoothstep(0.6, 1.35, d_lip), 0.0)
    # 5) mouth seam & lower neck collar fade
    d_mouth_line = np.hypot(xr / 0.025, (yr - (nose_p[1] - 0.037)) / 0.005)
    mouth_hole = np.where(np.isfinite(zr) & (zr > nose_p[2] - 0.050), 1.0 - smoothstep(0.6, 1.25, d_mouth_line), 0.0)
    neck_fade = np.where(np.isfinite(yr), smoothstep(neck_bot + 0.035, neck_bot + 0.105, yr), 0.0)
    # Also fade out dark/non-skin pixels (hair strands, sweater collar, shadows inside ears)
    clean_skin = is_skin_px & (scalp_est < 0.5) & (brow_mask < 0.35) & (eye_mask < 0.35) & (mouth_hole < 0.35) & (neck_fade > 0.3)
    print(f'Clean bare face skin texels: {clean_skin.sum()} / {hit.sum()}', flush=True)

    # Fill non-skin/missing texels with nearest valid skin texel for smooth filtering
    _, (sy, sx) = nd.distance_transform_edt(~clean_skin, return_indices=True)
    col_clean = col_raw[sy, sx]
    lum_clean = lum_raw[sy, sx]

    # Reference median skin tone from bare cheeks/forehead (neutral lit zone)
    ref_zone = clean_skin & (lip_mask < 0.1) & (zr > nose_p[2] - 0.07) & (yr > nose_p[1] - 0.015) & (yr < eye_y + 0.045)
    if ref_zone.sum() < 500:
        ref_zone = clean_skin & (lip_mask < 0.1)
    mean_col = np.median(col_raw[ref_zone], axis=0)
    print('Reference bare face linear RGB:', np.round(mean_col, 4), flush=True)

    # De-light slowly across the face so directional capture studio lighting does not bake one-sided shadows
    r_col = col_clean / np.maximum(mean_col, 1e-4)
    L_raw = r_col @ np.array([0.30, 0.59, 0.11])
    L_low = nd.gaussian_filter(L_raw, 36.0)
    L_delit = L_raw / np.maximum(L_low, 0.25) ** 0.82
    L_delit = np.clip(L_delit, 0.55, 1.45)

    # Chromaticity relative to luminance
    chroma = r_col / np.maximum(L_raw[..., None], 1e-4)
    # Remove extreme chromatic noise
    chroma = np.clip(chroma, 0.65, 1.45)
    # Smoothly damp facial hair / stubble / cheek shadow extremes via mid-band clamp
    light_ratio = L_delit[..., None] * (1.0 + (chroma - 1.0) * (0.48 + 0.12 * lip_mask[..., None]))
    # On dark skin: attenuate Ten24's pink haemoglobin flush, boost pore micro-contrast softly, keep lips natural
    L_mid = nd.gaussian_filter(L_delit, 10.0)
    L_fine = L_delit / np.maximum(L_mid, 1e-4)
    dark_L = (L_mid ** 0.65) * (L_fine ** 1.25)
    dark_ratio = dark_L[..., None] * (1.0 + (chroma - 1.0) * (0.28 + 0.18 * lip_mask[..., None]))
    # Blend back to 1.0 smoothly on scalp, brows, eyes, mouth seam, and lower neck collar
    skin_alpha = np.where(cov, 1.0, 0.0) * neck_fade * (1.0 - eye_mask) * (1.0 - brow_mask) * (1.0 - scalp_est) * (1.0 - mouth_hole)
    # Attenuate hair/shadow anomalies so shaved brows/stubble stay smooth
    non_skin_soft = nd.gaussian_filter((hit & (~is_skin_px)).astype(float), 5.0)
    skin_alpha *= np.clip(1.0 - non_skin_soft * 1.1, 0.0, 1.0)
    skin_alpha = nd.gaussian_filter(skin_alpha, 3.0)
    # Hard kill outside dilated island
    skin_alpha *= np.clip((10.0 - far) / 10.0, 0.0, 1.0)

    light_ratio = 1.0 + (light_ratio - 1.0) * skin_alpha[..., None]
    dark_ratio = 1.0 + (dark_ratio - 1.0) * skin_alpha[..., None]

    # Encode matching scanned() in build_players.py: sRGB((ratio/3)^(1/2.2))
    en = lambda a: np.uint8(np.round(np.clip(a / 3.0, 0.0, 1.0) ** (1.0 / 2.2) * 255.0))
    rgba_alpha = np.uint8(np.round(np.clip(skin_alpha, 0.0, 1.0) * 255.0))
    head_skin_img = np.dstack([np.concatenate([en(light_ratio), en(dark_ratio)], axis=1), np.tile(rgba_alpha, (1, 2))])
    Image.fromarray(head_skin_img).save(pm_dir / 'head_skin.png', optimize=True)
    print(f'Saved {pm_dir / "head_skin.png"} {head_skin_img.shape}', flush=True)

    # ---- Relief map (752 x 1408): geometric scan slopes + 16K pore/crease micro-relief + Laplacian hollows ----
    sl = buf[..., :2].copy()
    sl[~hit] = 0.0
    # Smooth high-slope noise on hair/eyebrows/edges
    rel_mask = np.where(hit, 1.0, 0.0) * neck_fade * (1.0 - eye_mask) * (1.0 - mouth_hole) * (1.0 - 0.85 * brow_mask) * (1.0 - 0.9 * scalp_est)
    rel_mask *= np.clip(1.0 - non_skin_soft * 0.9, 0.0, 1.0)
    rel_mask = nd.gaussian_filter(rel_mask, 2.5)
    rel_mask_dil = rel_mask * np.clip((10.0 - far) / 10.0, 0.0, 1.0)

    # Inpaint slopes cleanly to border before blending
    sl_fill = np.where((far < 14)[..., None], buf[iy_edt, ix_edt, :2], 0.0)
    sl_mag = np.linalg.norm(sl_fill, axis=2, keepdims=True)
    sl_smooth = np.stack([nd.gaussian_filter(sl_fill[..., c], 3.0) for c in (0, 1)], 2)
    sl_clean = np.where(sl_mag > 1.2, sl_smooth, sl_fill) * 0.95

    # Fine pore / micro-crease height extracted from 16K skin luminance (high-pass log-luminance)
    log_l = np.log(np.maximum(lum_clean, 0.02))
    h_pore = np.clip(nd.gaussian_filter(log_l, 0.7) - nd.gaussian_filter(log_l, 4.5), -0.22, 0.14) * 0.0012
    # Scale pixel spacing on head UV (~0.5 mm/px on face)
    gy, gx = np.gradient(h_pore / 0.00055)
    s_tot = (sl_clean + np.stack([gx, -gy], 2) * (1.0 - 0.65 * lip_mask[..., None])) * rel_mask_dil[..., None]
    # Softly saturate extreme slopes so lighting never breaks
    sm = np.linalg.norm(s_tot, axis=2, keepdims=True)
    s_tot = s_tot / np.maximum(1.0, (sm / 0.85) ** 1.6)
    nrm = np.concatenate([s_tot, np.ones((H, W, 1))], axis=2)
    nrm /= np.maximum(np.linalg.norm(nrm, axis=2, keepdims=True), 1e-9)

    hol_fill = np.where(far < 14, buf[iy_edt, ix_edt, 2], 0.0)
    hol_masked = hol_fill * rel_mask_dil
    openness = np.clip(0.75 + np.where(hol_masked > 0, hol_masked * 0.45, hol_masked) * 55.0, 0.35, 1.0)
    # Neutral baseline outside head island is (128, 128, 191) matching sculpt_relief.png
    head_rel = np.uint8(np.round(np.clip(np.stack([nrm[..., 0] * 0.5 + 0.5, nrm[..., 1] * 0.5 + 0.5, openness], 2), 0.0, 1.0) * 255.0))
    Image.fromarray(head_rel).save(pm_dir / 'head_relief.png', optimize=True)
    print(f'Saved {pm_dir / "head_relief.png"} {head_rel.shape}', flush=True)

    # Diagnostic contact sheet
    prev_l = np.uint8(np.round(np.clip(light_ratio * 0.4, 0.0, 1.0) ** (1.0 / 2.2) * 255.0))
    prev_d = np.uint8(np.round(np.clip(dark_ratio * 0.4, 0.0, 1.0) ** (1.0 / 2.2) * 255.0))
    Image.fromarray(np.concatenate([prev_l, prev_d, head_rel], axis=1)).resize((1504, 938)).save(out_dir / 'head_bake.png')
    print(f'Saved preview {out_dir / "head_bake.png"}', flush=True)


if __name__ == '__main__':
    main()
