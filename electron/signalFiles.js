'use strict';

const fs = require('fs');
const path = require('path');

const MAX_BYTES = 256 * 1024;

// Returns the parsed file, or null if it is missing, too big, not a plain file or not a JSON object.
function readSignalFile(file) {
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch (err) {
    return null;
  }
}

// Writes to a temporary file and renames it, so Study Forge never reads half a file.
function writeSignalFile(file, payload) {
  const text = JSON.stringify(payload);
  if (!text || Buffer.byteLength(text) > MAX_BYTES) throw new Error('signal payload is empty or too large');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

module.exports = { MAX_BYTES, readSignalFile, writeSignalFile };
