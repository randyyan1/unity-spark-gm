"""Reads BVH motion capture into global joint rotations and positions (right-handed, Y up)."""
import re
import numpy as np


def euler(axis, deg):
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    m = np.zeros(a.shape + (3, 3))
    i, j, k = {'X': (0, 1, 2), 'Y': (1, 2, 0), 'Z': (2, 0, 1)}[axis]
    m[..., i, i] = 1
    m[..., j, j] = c
    m[..., j, k] = -s
    m[..., k, j] = s
    m[..., k, k] = c
    return m


class Bvh:
    def __init__(self, path):
        text = open(path).read()
        head, body = text.split('MOTION')
        self.names, self.parents, offsets, self.channels = [], [], [], []
        stack = []
        current = -1
        for line in head.splitlines():
            w = line.split()
            if not w:
                continue
            if w[0] in ('ROOT', 'JOINT'):
                self.names.append(w[1])
                self.parents.append(current)
                offsets.append([0, 0, 0])
                self.channels.append([])
                current = len(self.names) - 1
                stack.append(current)
            elif w[0] == 'End':
                self.names.append(self.names[current] + 'End')
                self.parents.append(current)
                offsets.append([0, 0, 0])
                self.channels.append([])
                current = len(self.names) - 1
                stack.append(current)
            elif w[0] == 'OFFSET':
                offsets[current] = [float(x) for x in w[1:]]
            elif w[0] == 'CHANNELS':
                self.channels[current] = w[2:]
            elif w[0] == '}':
                stack.pop()
                current = stack[-1] if stack else -1
        self.offsets = np.array(offsets)
        self.dt = float(re.search(r'Frame Time:\s*([\d.]+)', body).group(1))
        rows = body.split('Frame Time:')[1].splitlines()[1:]
        self.data = np.array([[float(x) for x in r.split()] for r in rows if r.strip()])
        self.solve()

    def solve(self):
        n = len(self.data)
        self.rot = np.zeros((n, len(self.names), 3, 3))
        self.pos = np.zeros((n, len(self.names), 3))
        c = 0
        for j, parent in enumerate(self.parents):
            local = np.broadcast_to(np.eye(3), (n, 3, 3))
            move = np.broadcast_to(self.offsets[j], (n, 3)).copy()
            for ch in self.channels[j]:
                if ch.endswith('position'):
                    move[:, 'XYZ'.index(ch[0])] += self.data[:, c]
                else:
                    local = local @ euler(ch[0], self.data[:, c])
                c += 1
            if parent < 0:
                self.rot[:, j], self.pos[:, j] = local, move
            else:
                self.rot[:, j] = self.rot[:, parent] @ local
                self.pos[:, j] = self.pos[:, parent] + np.einsum('nij,nj->ni', self.rot[:, parent], move)

    def joint(self, name):
        return self.pos[:, self.names.index(name)]
