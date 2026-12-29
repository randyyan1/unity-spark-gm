"""Follows one player through a video and writes where 33 points of his body are, in metres, frame by frame.

    python3 video_track.py <pose_landmarker_heavy.task> <clip.mp4> <out.npz>

Uses MediaPipe Pose Landmarker (Apache 2.0): storage.googleapis.com/mediapipe-models/pose_landmarker. The camera may pan:
the wall behind the player tells how far it turned. Needs mediapipe, opencv-python-headless, numpy and scipy.
"""
import sys

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as tasks
from mediapipe.tasks.python import vision
from scipy.ndimage import gaussian_filter1d

MODEL, VIDEO, OUT = sys.argv[1:4]
TORSO = [11, 12, 23, 24]


def read(path):
    c = cv2.VideoCapture(path)
    frames = []
    while True:
        ok, f = c.read()
        if not ok:
            return frames, c.get(cv2.CAP_PROP_FPS)
        frames.append(f)


def track(images, fps):
    options = vision.PoseLandmarkerOptions(base_options=tasks.BaseOptions(model_asset_path=MODEL), running_mode=vision.RunningMode.VIDEO,
                                           min_pose_detection_confidence=.3, min_tracking_confidence=.5)
    world, image, seen = np.full((len(images), 33, 3), np.nan), np.full((len(images), 33, 2), np.nan), np.zeros((len(images), 33))
    with vision.PoseLandmarker.create_from_options(options) as finder:
        for k, f in enumerate(images):
            rgb = cv2.cvtColor(f, cv2.COLOR_BGR2RGB)
            r = finder.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), int(k * 1000 / fps))
            if r.pose_world_landmarks:
                world[k] = [[p.x, p.y, p.z] for p in r.pose_world_landmarks[0]]
                image[k] = [[p.x * f.shape[1], p.y * f.shape[0]] for p in r.pose_landmarks[0]]
                seen[k] = [p.visibility for p in r.pose_landmarks[0]]
    return world, image, seen


def fill(a):
    ok = ~np.isnan(a)
    return np.interp(np.arange(len(a)), np.flatnonzero(ok), a[ok])


frames, fps = read(VIDEO)
n, (h, w) = len(frames), frames[0].shape[:2]

# Once over the whole picture to find him, then again on a close crop that goes with him.
_, image, _ = track(frames, fps)
middle = np.stack([gaussian_filter1d(fill(np.nanmean(image[:, TORSO, a], 1)), 3) for a in (0, 1)], 1)
tall = gaussian_filter1d(fill(np.nanmax(image[..., 1], 1) - np.nanmin(image[..., 1], 1)), 6)
crops, views = [], []
for f, (x, y), t in zip(frames, middle, tall):
    side = max(240, 1.7 * t)
    s = 768 / side
    m = np.array([[s, 0, -s * (x - side / 2)], [0, s, -s * (y - side / 2)]])
    crops.append(cv2.warpAffine(f, m, (768, 768), flags=cv2.INTER_CUBIC if s > 1 else cv2.INTER_AREA))
    views.append(m)
world, close, seen = track(crops, fps)
image = np.stack([(close[k] - views[k][:, 2]) / views[k][0, 0] for k in range(n)])

# How the camera moved, from corners on the background.
grey = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in frames]
steady = [np.eye(3)]
for k in range(1, n):
    mask = np.full((h, w), 255, np.uint8)
    (x, y), r = middle[k - 1], tall[k - 1] * .6
    cv2.rectangle(mask, (int(x - r), int(y - 1.4 * r)), (int(x + r), int(y + 1.4 * r)), 0, -1)
    mask[int(h * .75):] = 0
    a = cv2.goodFeaturesToTrack(grey[k - 1], 400, .005, 12, mask=mask)
    m = None
    if a is not None and len(a) >= 4:
        b, found, _ = cv2.calcOpticalFlowPyrLK(grey[k - 1], grey[k], a, None, winSize=(31, 31), maxLevel=4)
        ok = found.ravel() == 1
        if ok.sum() >= 4:
            m, _ = cv2.estimateAffinePartial2D(b[ok], a[ok], ransacReprojThreshold=1.5)
    steady.append(steady[-1] if m is None else steady[-1] @ np.vstack([m, [0, 0, 1]]))
still = np.einsum('nij,nkj->nki', np.array(steady), np.dstack([image, np.ones((n, 33))]))[..., :2]

np.savez_compressed(OUT, world=world, image=image, still=still, seen=seen, fps=fps, size=(w, h))
print(f'{VIDEO}: {n} frames, lost in {int(np.isnan(world[:, 0, 0]).sum())}, seen {seen.mean():.0%}')
