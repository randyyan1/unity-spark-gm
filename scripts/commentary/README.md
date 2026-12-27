# The announcers

Gus Halloran calls the match and Nia Calloway explains it. Both are invented. Their voices are computer voices from
[Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0, voices `am_fenrir` and `af_heart`); no real announcer and no
television recording is copied.

- What they say: `src/data/commentaryData.js`
- When they say it: `src/match/commentary.js`
- The recordings: `data/voices/announcers.bin`

They are recorded ahead of time in small pieces (a surname, a score, half a sentence) and put together while the match runs, so
the game itself only plays sounds.

After changing a line, a club or a surname, record what is new:

```
pip install kokoro-onnx soundfile numpy
# kokoro-v1.0.onnx and voices-v1.0.bin come from github.com/thewh1teagle/kokoro-onnx, release model-files-v1.0
node scripts/commentary/list-words.js > words.json
python scripts/commentary/build_voices.py words.json <folder with those two files> data/voices/announcers.bin
```

Pieces that are in the file already are kept. All of them together take about 20 minutes on four processor cores.
