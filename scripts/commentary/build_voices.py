"""Records the announcers: python build_voices.py words.json <folder with the Kokoro files> data/voices/announcers.bin

See README.md in this folder. Words that are in the file already keep their sound; delete the file to record all of
them again, for example with other voices. The file it writes: "BMV1", the length of the head, the head as JSON
({who: {words: [at, length]}}), then one Ogg Opus sound after another.
"""
import io
import json
import re
import struct
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import onnxruntime as rt
import soundfile as sf
from kokoro_onnx import Kokoro

# Voice, speed, speed when loud, and how much higher the loud ones are said.
VOICES = {"gus": ("am_fenrir", 1.06, 1.05, 1.05), "nia": ("af_heart", 1.05, 1.05, 1.0)}
# What the voice would read wrong as it is written.
SPELL = [(r"\b76ers", "seventy sixers"), (r"\bmid range", "mid-range"), (r"\bSt\. Louis", "Saint Louis")]
LEVEL = 0.12


def trim(x, rate):
    """Cuts the silence off both ends, keeping the soft start and tail of a word."""
    size = rate // 200
    power = np.sqrt(np.convolve(x ** 2, np.ones(size) / size, "same"))
    loud = np.nonzero(power > 0.012 * max(1e-6, power.max()) + 0.0008)[0]
    if not len(loud):
        return x
    x = x[max(0, loud[0] - rate // 100): loud[-1] + rate // 40].copy()
    fade = rate // 200
    x[:fade] *= np.linspace(0, 1, fade)
    x[-fade:] *= np.linspace(1, 0, fade)
    return x


def higher(x, by):
    """Raises the pitch. It gets shorter by as much, which suits a shout."""
    if by == 1:
        return x
    return np.interp(np.arange(0, len(x) - 1, by), np.arange(len(x)), x)


def level(x, loud):
    """The same loudness for every piece, so a sentence made of several does not jump."""
    busy = np.abs(x) > 0.02 * np.abs(x).max()
    x = x * (LEVEL * (1.25 if loud else 1) / np.sqrt((x[busy] ** 2).mean()))
    return np.tanh(x * 1.4) / 1.4


def recorded(path):
    """The sounds in a file made earlier: {(who, words): bytes}."""
    if not path.exists():
        return {}
    data = path.read_bytes()
    size, = struct.unpack("<I", data[4:8])
    head = json.loads(data[8:8 + size])
    return {(who, text): data[8 + size + at:8 + size + at + n] for who, list_ in head.items() for text, (at, n) in list_.items()}


def main():
    words, folder, out = json.load(open(sys.argv[1])), Path(sys.argv[2]), Path(sys.argv[3])
    options = rt.SessionOptions()
    options.intra_op_num_threads = 1
    session = rt.InferenceSession(str(folder / "kokoro-v1.0.onnx"), options, providers=["CPUExecutionProvider"])
    kokoro = Kokoro.from_session(session, str(folder / "voices-v1.0.bin"))
    old = recorded(out)
    spoken = {}

    def say(job):
        who, text, loud = job
        if (who, text) in old:
            return who, text, old[who, text]
        voice, calm, fast, pitch = VOICES[who]
        for wrong, right in SPELL:
            text = re.sub(wrong, right, text)
        x, rate = kokoro.create(spoken[text], voice=voice, speed=fast if loud else calm, is_phonemes=True, trim=False)
        x = level(higher(trim(x, rate), pitch if loud else 1), loud)
        ogg = io.BytesIO()
        sf.write(ogg, x, rate, format="OGG", subtype="OPUS", compression_level=0.92)
        return who, job[1], ogg.getvalue()

    jobs = [(who, text, loud) for who, list_ in words.items() for text, loud in list_]
    # Turning letters into sounds is not safe to do on several threads.
    for who, text, _ in jobs:
        if (who, text) in old:
            continue
        for wrong, right in SPELL:
            text = re.sub(wrong, right, text)
        spoken[text] = kokoro.tokenizer.phonemize(text, "en-us")
    head, body = {who: {} for who in words}, io.BytesIO()
    with ThreadPoolExecutor(4) as pool:
        for i, (who, text, ogg) in enumerate(pool.map(say, jobs)):
            head[who][text] = [body.tell(), len(ogg)]
            body.write(ogg)
            if i % 250 == 0:
                print(f"{i} of {len(jobs)}", flush=True)
    top = json.dumps(head, ensure_ascii=False, separators=(",", ":")).encode()
    out.write_bytes(b"BMV1" + struct.pack("<I", len(top)) + top + body.getvalue())
    print(f"{len(jobs)} pieces, {out.stat().st_size / 1e6:.1f} MB")


main()
