const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');

// Tính thời lượng file WAV bằng cách đọc header (không cần ffprobe).
function getWavDuration(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(12);
    fs.readSync(fd, buf, 0, 12, 0);
    if (buf.toString('ascii', 0, 4) !== 'RIFF') { fs.closeSync(fd); return null; }
    let pos = 12;
    let byteRate = 0, dataSize = 0;
    const chunkHdr = Buffer.alloc(8);
    const stat = fs.fstatSync(fd);
    while (pos + 8 <= stat.size) {
      fs.readSync(fd, chunkHdr, 0, 8, pos);
      const id = chunkHdr.toString('ascii', 0, 4);
      const size = chunkHdr.readUInt32LE(4);
      if (id === 'fmt ') {
        const fmt = Buffer.alloc(size);
        fs.readSync(fd, fmt, 0, size, pos + 8);
        byteRate = fmt.readUInt32LE(8); // bytes/sec
      } else if (id === 'data') {
        dataSize = size;
        break;
      }
      pos += 8 + size + (size % 2);
    }
    fs.closeSync(fd);
    if (byteRate > 0 && dataSize > 0) return dataSize / byteRate;
  } catch {}
  return null;
}

function toFf(p) { return p.replace(/\\/g, '/'); }
// Thoát đường dẫn cho danh sách concat demuxer: dấu ' phải viết thành '\'' (không thì đứt chuỗi)
function ffConcat(p) { return toFf(p).replace(/'/g, "'\\''"); }

function srtTime(s) {
  const ms = Math.round(s * 1000);
  const hh = String(Math.floor(ms / 3600000)).padStart(2, '0');
  const mm = String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0');
  const ss = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
  const mmm = String(ms % 1000).padStart(3, '0');
  return `${hh}:${mm}:${ss},${mmm}`;
}

// Chia 1 đoạn lời thành các cue ngắn (~84 ký tự, cắt ở ranh giới câu/từ), wrap 2 dòng.
function splitCaption(text, maxChars = 84) {
  const sentences = text.replace(/\s+/g, ' ').trim().match(/[^.!?…]+[.!?…]*\s*/g) || [text];
  const cues = [];
  let cur = '';
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    if ((cur + ' ' + piece).trim().length <= maxChars) {
      cur = (cur ? cur + ' ' : '') + piece;
    } else {
      if (cur) cues.push(cur);
      if (piece.length <= maxChars) { cur = piece; }
      else {
        // câu dài: cắt theo từ
        const words = piece.split(' ');
        let line = '';
        for (const w of words) {
          if ((line + ' ' + w).trim().length <= maxChars) line = (line ? line + ' ' : '') + w;
          else { if (line) cues.push(line); line = w; }
        }
        cur = line;
      }
    }
  }
  if (cur) cues.push(cur);
  // wrap mỗi cue thành tối đa 2 dòng ~42 ký tự
  return cues.map(c => {
    if (c.length <= 42) return c;
    const words = c.split(' ');
    let l1 = '', l2 = '';
    for (const w of words) {
      if (!l2 && (l1 + ' ' + w).trim().length <= 42) l1 = (l1 ? l1 + ' ' : '') + w;
      else l2 = (l2 ? l2 + ' ' : '') + w;
    }
    return l2 ? `${l1}\n${l2}` : l1;
  });
}

function buildSrt(items, durations) {
  let idx = 1, t = 0;
  const out = [];
  items.forEach((it, i) => {
    const dur = durations[i];
    const text = (it.text || '').trim();
    const start = t, end = t + dur;
    if (text) {
      const cues = splitCaption(text);
      const totalLen = cues.reduce((a, c) => a + c.replace('\n', ' ').length, 0) || 1;
      let ct = start;
      cues.forEach((c, j) => {
        const cd = dur * (c.replace('\n', ' ').length / totalLen);
        const cs = ct;
        const ce = (j === cues.length - 1) ? end : Math.min(end, ct + cd);
        out.push(`${idx++}\n${srtTime(cs)} --> ${srtTime(ce)}\n${c}\n`);
        ct = ce;
      });
    }
    t = end;
  });
  return out.join('\n');
}

function runFfmpeg(args, onLine) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    let err = '';
    proc.stderr.on('data', d => {
      const s = d.toString();
      err += s;
      if (err.length > 20000) err = err.slice(-20000);
      if (onLine) s.split(/\r|\n/).forEach(l => { if (l.trim()) onLine(l); });
    });
    proc.on('error', reject);
    proc.on('close', code => code === 0 ? resolve() : reject(new Error('ffmpeg lỗi (code ' + code + '):\n' + err.slice(-1200))));
  });
}

function parseTime(line) {
  const m = line.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return null;
  return (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
}

// items: [{ image: path, audio: path, duration?: number, text?: string }]
async function assemble({ items, outPath, workDir, width = 1920, height = 1080, fps = 30, burnSubtitles = false, onProgress }) {
  fs.mkdirSync(workDir, { recursive: true });
  const normDir = path.join(workDir, 'norm');
  fs.mkdirSync(normDir, { recursive: true });

  // thời lượng từng đoạn
  const durations = items.map((it, i) => it.duration || getWavDuration(it.audio) || 3);
  const total = durations.reduce((a, b) => a + b, 0);

  // Xuất file phụ đề .srt (luôn tạo — tiện upload YouTube)
  const srtPath = outPath.replace(/\.[^.]+$/, '') + '.srt';
  try { fs.writeFileSync(srtPath, buildSrt(items, durations), 'utf8'); } catch {}

  // 1) Chuẩn hoá ảnh về cùng kích thước (scale + pad)
  const vf = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
  const normImages = [];
  for (let i = 0; i < items.length; i++) {
    const dst = path.join(normDir, `img_${String(i + 1).padStart(4, '0')}.png`);
    await runFfmpeg(['-y', '-i', items[i].image, '-vf', vf, dst]);
    normImages.push(dst);
    if (onProgress) onProgress({ stage: 'normalize', pct: Math.round(((i + 1) / items.length) * 25) });
  }

  // 2) Nối audio các đoạn -> narration.wav
  const audioListPath = path.join(workDir, 'audiolist.txt');
  fs.writeFileSync(audioListPath, items.map(it => `file '${ffConcat(it.audio)}'`).join('\n'), 'utf8');
  const narration = path.join(workDir, 'narration.wav');
  await runFfmpeg(['-y', '-f', 'concat', '-safe', '0', '-i', audioListPath, '-c', 'copy', narration]);
  if (onProgress) onProgress({ stage: 'audio', pct: 30 });

  // 3) Danh sách ảnh + thời lượng cho concat demuxer
  const imgListPath = path.join(workDir, 'imglist.txt');
  let lines = [];
  normImages.forEach((img, i) => {
    lines.push(`file '${ffConcat(img)}'`);
    lines.push(`duration ${durations[i].toFixed(3)}`);
  });
  lines.push(`file '${ffConcat(normImages[normImages.length - 1])}'`); // lặp ảnh cuối (yêu cầu của concat demuxer)
  fs.writeFileSync(imgListPath, lines.join('\n'), 'utf8');

  // 4) Ghép video cuối
  const finalArgs = [
    '-y',
    '-f', 'concat', '-safe', '0', '-i', imgListPath,
    '-i', narration,
    '-r', String(fps),
  ];
  if (burnSubtitles) {
    // escape path cho subtitles filter trên Windows: \ -> / , : -> \:
    const subEsc = srtPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "'\\''");
    finalArgs.push('-vf', `subtitles='${subEsc}':force_style='FontName=Arial,FontSize=22,Outline=2,Shadow=0,MarginV=40'`);
  }
  finalArgs.push(
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast',
    '-c:a', 'aac', '-b:a', '192k',
    '-shortest',
    outPath,
  );
  await runFfmpeg(finalArgs, (line) => {
    const t = parseTime(line);
    if (t != null && total > 0 && onProgress) {
      onProgress({ stage: 'render', pct: Math.min(99, 30 + Math.round((t / total) * 69)) });
    }
  });

  if (onProgress) onProgress({ stage: 'done', pct: 100 });
  return { outPath, srtPath, total };
}

module.exports = { assemble, getWavDuration };
