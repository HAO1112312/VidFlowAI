const { app, BrowserWindow, ipcMain, dialog, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const gemini = require('./lib/gemini');
const skills = require('./lib/skills');
const voicebox = require('./lib/voicebox');
const video = require('./lib/video');
const browser = require('./lib/browser');

const SETTINGS_PATH = () => path.join(app.getPath('userData'), 'settings.json');

const DEFAULT_SETTINGS = {
  apiKey: '',
  textModel: 'gemini-2.5-flash',
  imageModel: 'gemini-2.5-flash-image',
  concurrency: 3,
  consistency: true,
  outputDir: '',
  vbUrl: 'http://127.0.0.1:17493',
};

function loadSettings() {
  try {
    const raw = fs.readFileSync(SETTINGS_PATH(), 'utf8');
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
function saveSettings(s) {
  const merged = { ...loadSettings(), ...s };
  fs.writeFileSync(SETTINGS_PATH(), JSON.stringify(merged, null, 2), 'utf8');
  return merged;
}

// ---- Tính phân bổ ảnh theo 6 parts ----
function computeDistribution(total, mode, customCounts) {
  total = Math.max(1, parseInt(total, 10) || 1);
  let weights;
  if (mode === 'EVEN') weights = [1, 1, 1, 1, 1, 1];
  else if (mode === 'CLIMAX') weights = [0.08, 0.18, 0.04, 0.18, 0.42, 0.10];
  else weights = [0.12, 0.25, 0.05, 0.24, 0.26, 0.08]; // AUTO

  if (mode === 'CUSTOM' && Array.isArray(customCounts) && customCounts.length === 6) {
    return customCounts.map(n => Math.max(0, parseInt(n, 10) || 0));
  }

  const sum = weights.reduce((a, b) => a + b, 0);
  let parts = weights.map(w => Math.max(1, Math.round((total * w) / sum)));
  // điều chỉnh cho khớp total (ưu tiên cộng/trừ ở Part 5 - climax)
  let diff = total - parts.reduce((a, b) => a + b, 0);
  let i = 4;
  while (diff !== 0) {
    if (diff > 0) { parts[i] += 1; diff--; }
    else if (parts[i] > 1) { parts[i] -= 1; diff++; }
    i = (i + 1) % 6;
  }
  return parts;
}

function distributionString(parts) {
  const labels = ['Part1(Opening)', 'Part2(Act1)', 'Part3(CTA1)', 'Part4(Act2)', 'Part5(Climax)', 'Part6(Outro)'];
  return parts.map((n, idx) => `${labels[idx]}: ${n}`).join(' | ');
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 940,
    minHeight: 640,
    backgroundColor: '#0b0f1a',
    title: 'Bible Image Flow — Nano Banana',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  return win;
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// ============ IPC ============
ipcMain.handle('settings:get', () => loadSettings());
ipcMain.handle('settings:save', (e, s) => saveSettings(s));

ipcMain.handle('gemini:test', async (e, { apiKey, textModel }) => {
  await gemini.testKey({ apiKey, model: textModel });
  return true;
});

ipcMain.handle('niches:list', () => skills.listNiches());

// ===== Lưu / khôi phục dự án (kịch bản + prompt) để không mất khi mở lại app =====
const PROJECT_PATH = () => path.join(app.getPath('userData'), 'last-project.json');
ipcMain.handle('project:save', (e, data) => {
  try { fs.writeFileSync(PROJECT_PATH(), JSON.stringify(data || {}), 'utf8'); } catch {}
  return true;
});
ipcMain.handle('project:load', () => {
  try { return JSON.parse(fs.readFileSync(PROJECT_PATH(), 'utf8')); } catch { return null; }
});
// Nạp _prompts.json từ thư mục ảnh (hoặc thư mục cha)
ipcMain.handle('project:loadFolder', (e, folder) => {
  if (!folder) return null;
  const candidates = [folder, path.dirname(folder), path.dirname(path.dirname(folder))];
  for (const dir of candidates) {
    try {
      const arr = JSON.parse(fs.readFileSync(path.join(dir, '_prompts.json'), 'utf8'));
      if (Array.isArray(arr) && arr.length) {
        let title = '';
        try { title = (fs.readFileSync(path.join(dir, '_script.txt'), 'utf8').split('\n')[0] || '').trim(); } catch {}
        return { prompts: arr, title };
      }
    } catch {}
  }
  return null;
});

ipcMain.handle('script:generate', async (e, { topic, length, tone, niche }) => {
  const s = loadSettings();
  const out = await gemini.generateText({
    apiKey: s.apiKey,
    model: s.textModel,
    systemInstruction: skills.scriptSystemPrompt(niche),
    userPrompt: skills.scriptUserPrompt({ topic, length, tone }),
    temperature: 0.95,
    maxOutputTokens: 16384,
    onRetry: (info) => { try { e.sender.send('gemini:wait', info); } catch {} },
  });
  // tách TITLE: dòng đầu nếu có
  let title = topic;
  let body = out;
  const m = out.match(/^\s*TITLE:\s*(.+)$/im);
  if (m) {
    title = m[1].trim();
    body = out.replace(m[0], '').trim();
  }
  return { title, script: body };
});

ipcMain.handle('prompts:generate', async (e, payload) => {
  const s = loadSettings();
  const { script, total, mode, customCounts, sceneType, textLabels, niche } = payload;
  const parts = computeDistribution(total, mode, customCounts);
  const realTotal = parts.reduce((a, b) => a + b, 0);
  const distStr = `${mode} → ${distributionString(parts)} | TỔNG ${realTotal}`;

  const out = await gemini.generateText({
    apiKey: s.apiKey,
    model: s.textModel,
    systemInstruction: skills.imageSystemPrompt(niche),
    userPrompt: skills.imageUserPrompt({ script, total: realTotal, distribution: distStr, sceneType, textLabels }),
    temperature: 0.85,
    json: true,
    maxOutputTokens: 16384,
    onRetry: (info) => { try { e.sender.send('gemini:wait', info); } catch {} },
  });

  let parsed;
  try {
    parsed = JSON.parse(out);
  } catch {
    const m = out.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Không parse được JSON prompt từ model.');
    parsed = JSON.parse(m[0]);
  }
  const images = (parsed.images || parsed.prompts || []).map((it, i) => ({
    index: it.index || i + 1,
    part: it.part || 0,
    title: it.title || `Scene ${i + 1}`,
    prompt: it.prompt || '',
    negative_prompt: it.negative_prompt || it.negativePrompt || '',
    narration: it.narration || it.script_reference || '',
  }));
  return { images, distribution: distStr, parts };
});

function mmss(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

ipcMain.handle('seo:generate', async (e, { title, script }) => {
  const s = loadSettings();
  const out = await gemini.generateText({
    apiKey: s.apiKey,
    model: s.textModel,
    systemInstruction: skills.seoSystemPrompt(),
    userPrompt: skills.seoUserPrompt({ title, script }),
    temperature: 0.85,
    json: true,
    maxOutputTokens: 8192,
  });
  let d;
  try { d = JSON.parse(out); }
  catch { const m = out.match(/\{[\s\S]*\}/); if (!m) throw new Error('Không parse được JSON SEO.'); d = JSON.parse(m[0]); }

  // Ước lượng tổng thời lượng từ số từ (~150 wpm = 2.5 từ/giây)
  const words = (script.match(/\S+/g) || []).length;
  const totalSec = Math.max(1, Math.round(words / 2.5));
  const lowScript = script.toLowerCase();

  // Tính timestamp cho từng chapter theo vị trí trích dẫn trong script
  let chapters = (d.chapters || []).map((c, i) => {
    let sec = 0;
    if (i === 0) sec = 0;
    else {
      const ex = (c.start_excerpt || '').toLowerCase().trim().split(/\s+/).slice(0, 5).join(' ');
      const idx = ex ? lowScript.indexOf(ex) : -1;
      sec = idx >= 0 ? Math.round((idx / lowScript.length) * totalSec) : Math.round((i / (d.chapters.length || 1)) * totalSec);
    }
    return { label: c.label || `Chapter ${i + 1}`, sec };
  });
  // đảm bảo tăng dần, chương đầu = 0
  chapters.sort((a, b) => a.sec - b.sec);
  for (let i = 1; i < chapters.length; i++) if (chapters[i].sec <= chapters[i - 1].sec) chapters[i].sec = chapters[i - 1].sec + 15;
  if (chapters.length) chapters[0].sec = 0;
  const chapterLines = chapters.map(c => `${mmss(c.sec)} ${c.label}`).join('\n');

  const tags = (d.tags || []).slice(0, 15);
  const hashtags = (d.hashtags || []).map(h => h.startsWith('#') ? h : '#' + h);
  const description = [
    (d.description_intro || '').trim(),
    '⏱️ Chapters:\n' + chapterLines,
    (d.cta || '').trim(),
    hashtags.join(' '),
  ].filter(Boolean).join('\n\n');

  return {
    titles: d.titles || [],
    description,
    tags,
    tagsString: tags.join(', '),
    hashtags,
    pinned_comment: d.pinned_comment || '',
    chapters,
    estimatedRuntime: mmss(totalSec),
  };
});

ipcMain.handle('thumbnail:generate', async (e, { title, script }) => {
  const s = loadSettings();
  const out = await gemini.generateText({
    apiKey: s.apiKey,
    model: s.textModel,
    systemInstruction: skills.thumbnailSystemPrompt(),
    userPrompt: skills.thumbnailUserPrompt({ title, script }),
    temperature: 0.85,
    json: true,
    maxOutputTokens: 8192,
  });
  let parsed;
  try { parsed = JSON.parse(out); }
  catch { const m = out.match(/\{[\s\S]*\}/); if (!m) throw new Error('Không parse được JSON thumbnail.'); parsed = JSON.parse(m[0]); }
  const thumbs = (parsed.thumbnails || parsed.variations || []).map((t, i) => ({
    variation: t.variation || String.fromCharCode(65 + i),
    pattern: t.pattern || '',
    rationale: t.rationale || '',
    overlay_text: t.overlay_text || '',
    prompt_with_text: t.prompt_with_text || t.with_text || '',
    prompt_without_text: t.prompt_without_text || t.without_text || '',
  }));
  return { thumbnails: thumbs };
});

ipcMain.handle('image:generate', async (e, { prompt, negative_prompt, referenceImages, aspectRatio }) => {
  const s = loadSettings();
  let fullPrompt = prompt;
  if (negative_prompt) fullPrompt += `\n\nAvoid: ${negative_prompt}`;
  const img = await gemini.generateImage({
    apiKey: s.apiKey,
    model: s.imageModel,
    prompt: fullPrompt,
    referenceImages: referenceImages || [],
    aspectRatio: aspectRatio || '16:9',
  });
  return img; // { mimeType, data(base64) }
});

ipcMain.handle('dialog:chooseFolder', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return r.filePaths[0];
});

ipcMain.handle('file:ensureDir', async (e, dir) => {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
});

ipcMain.handle('file:saveImage', async (e, { folder, filename, base64, mimeType }) => {
  fs.mkdirSync(folder, { recursive: true });
  const ext = (mimeType && mimeType.includes('jpeg')) ? 'jpg' : 'png';
  const safe = filename.replace(/[\\/:*?"<>|]/g, '_');
  const full = path.join(folder, `${safe}.${ext}`);
  fs.writeFileSync(full, Buffer.from(base64, 'base64'));
  return full;
});

ipcMain.handle('file:saveText', async (e, { folder, filename, content }) => {
  fs.mkdirSync(folder, { recursive: true });
  const full = path.join(folder, filename);
  fs.writeFileSync(full, content, 'utf8');
  return full;
});

ipcMain.handle('shell:openFolder', async (e, folder) => {
  if (folder) shell.openPath(folder);
  return true;
});

ipcMain.handle('shell:openExternal', async (e, url) => {
  if (url) await shell.openExternal(url);
  return true;
});

ipcMain.handle('clipboard:write', async (e, text) => {
  clipboard.writeText(text || '');
  return true;
});

// ---- VoiceBox (TTS) ----
ipcMain.handle('vb:health', async () => {
  const s = loadSettings();
  return voicebox.health(s.vbUrl);
});
ipcMain.handle('vb:profiles', async () => {
  const s = loadSettings();
  return voicebox.listProfiles(s.vbUrl);
});
ipcMain.handle('vb:presets', async (e, engine) => {
  const s = loadSettings();
  return voicebox.listPresetVoices(s.vbUrl, engine);
});
ipcMain.handle('vb:generate', async (e, { profile_id, engine, voiceId, voiceName, text, language, instruct }) => {
  const s = loadSettings();
  let pid = profile_id;
  // Nếu chọn trực tiếp engine+giọng (không qua profile có sẵn) -> tự tạo/tái dùng profile preset
  if (!pid && engine && voiceId) {
    pid = await voicebox.ensurePresetProfile(s.vbUrl, { engine, voiceId, voiceName, language });
  }
  if (!pid) throw new Error('Thiếu profile_id hoặc engine+giọng.');
  const onPoll = (tries) => { try { e.sender.send('vb:progress', { seconds: tries * 2 }); } catch {} };
  const gen = await voicebox.generate(s.vbUrl, { profile_id: pid, text, language, engine, instruct }, onPoll);
  const audio = await voicebox.fetchAudio(s.vbUrl, gen.id);
  return { ...gen, ...audio };
});
ipcMain.handle('vb:cudaStatus', async () => voicebox.cudaStatus(loadSettings().vbUrl));
ipcMain.handle('vb:cudaDownload', async () => voicebox.cudaDownload(loadSettings().vbUrl));
ipcMain.handle('vb:cudaProgress', async () => voicebox.cudaProgress(loadSettings().vbUrl));
ipcMain.handle('vb:cudaDisable', async () => voicebox.cudaDisable(loadSettings().vbUrl));

// Liệt kê ảnh trong folder (sắp xếp tự nhiên theo tên)
ipcMain.handle('fs:listImages', async (e, folder) => {
  const exts = new Set(['.png', '.jpg', '.jpeg', '.webp']);
  let files = fs.readdirSync(folder).filter(f => exts.has(path.extname(f).toLowerCase()) && !f.startsWith('_'));
  return files.map(f => {
    const full = path.join(folder, f);
    let st = {};
    try { st = fs.statSync(full); } catch {}
    return { name: f, path: full, mtime: st.mtimeMs || 0, birthtime: st.birthtimeMs || st.ctimeMs || 0 };
  });
});

// Ghép video (gửi progress qua 'video:progress')
ipcMain.handle('video:assemble', async (e, { items, outPath, workDir, width, height, fps }) => {
  const onProgress = (p) => { try { e.sender.send('video:progress', p); } catch {} };
  return video.assemble({ items, outPath, workDir, width, height, fps, onProgress });
});

ipcMain.handle('file:saveAudio', async (e, { folder, filename, base64, mimeType }) => {
  fs.mkdirSync(folder, { recursive: true });
  const ext = (mimeType && mimeType.includes('mpeg')) ? 'mp3' : (mimeType && mimeType.includes('ogg')) ? 'ogg' : 'wav';
  const safe = filename.replace(/[\\/:*?"<>|]/g, '_');
  const full = path.join(folder, `${safe}.${ext}`);
  fs.writeFileSync(full, Buffer.from(base64, 'base64'));
  return full;
});

// ===== Tự động hoá Google Flow (Playwright) =====
const FLOW_PROFILE_DIR = () => path.join(app.getPath('userData'), 'flow-chrome-profile');

ipcMain.handle('browser:launch', async (e, opts) => browser.launch({
  userDataDir: FLOW_PROFILE_DIR(),
  target: (opts && opts.target) || 'flow',
  windowMode: (opts && opts.windowMode) || 'normal',
}));
ipcMain.handle('browser:status', async () => browser.status());
ipcMain.handle('browser:probe', async () => browser.probe());
ipcMain.handle('browser:close', async () => browser.close());
ipcMain.handle('browser:stop', async () => { browser.stop(); return true; });

// Chống trùng: prompt nào gần-trùng prompt trước thì thêm biến thể góc máy/bố cục để model ra ảnh khác.
const PROMPT_VARIATIONS = [
  'wide establishing shot', 'intimate close-up', 'high-angle view from above', 'low-angle view',
  'side profile composition', 'over-the-shoulder perspective', 'golden-hour lighting',
  'soft diffused morning light', 'dramatic backlight with long shadows', "bird's-eye view",
  'three-quarter angle', 'silhouette against bright background',
];
function diversifyPrompts(prompts) {
  const toks = (s) => new Set(String(s || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length > 3));
  const sigs = [];
  let vi = 0;
  return prompts.map((p) => {
    const t = toks(p.prompt);
    let dup = false;
    for (const s of sigs) {
      const inter = [...t].filter(x => s.has(x)).length;
      const uni = new Set([...t, ...s]).size || 1;
      if (inter / uni > 0.7) { dup = true; break; }
    }
    sigs.push(t);
    if (dup) {
      const mod = PROMPT_VARIATIONS[vi++ % PROMPT_VARIATIONS.length];
      return { ...p, prompt: `${p.prompt}, ${mod}, distinct unique composition` };
    }
    return p;
  });
}

ipcMain.handle('browser:autoGenerate', async (e, { prompts, outputDir, consistency = true, downloadMode = 'zip', concurrency = 1, retry = true, thumbCount = 0 }) => {
  const send = (msg) => { try { e.sender.send('browser:progress', msg); } catch {} };
  return browser.autoGenerate({ prompts: diversifyPrompts(prompts), outputDir, consistency, downloadMode, concurrency, retry, thumbCount, onProgress: send });
});

// Nút 1-chạm: mở Chrome (nếu cần) rồi chạy batch luôn
ipcMain.handle('browser:autoRun', async (e, { prompts, outputDir, consistency = true, downloadMode = 'zip', concurrency = 1, retry = true, thumbCount = 0, target = 'flow', windowMode = 'normal' }) => {
  const send = (msg) => { try { e.sender.send('browser:progress', msg); } catch {} };
  send({ type: 'launching' });
  await browser.launch({ userDataDir: FLOW_PROFILE_DIR(), target, windowMode });
  return browser.autoGenerate({ prompts: diversifyPrompts(prompts), outputDir, consistency, downloadMode, concurrency, retry, thumbCount, onProgress: send });
});

// Random chủ đề từ từ khoá
ipcMain.handle('topic:random', async (e, { keyword, niche }) => {
  const s = loadSettings();
  try {
    const out = await gemini.generateText({
      apiKey: s.apiKey, model: s.textModel, temperature: 1.0, maxOutputTokens: 200, thinkingBudget: 0, retries: 0,
      systemInstruction: 'Bạn là chuyên gia đặt tiêu đề video YouTube viral. Chỉ trả về DUY NHẤT 1 tiêu đề tiếng Anh, không giải thích, không dấu ngoặc kép.',
      userPrompt: `Niche: ${niche || 'general'}. Từ khoá: "${keyword || ''}". Tạo 1 tiêu đề video YouTube tiếng Anh hấp dẫn, gây tò mò, bám từ khoá. Chỉ in tiêu đề.`,
    });
    return out.replace(/^["'\s]+|["'\s]+$/g, '').split('\n')[0].trim();
  } catch (err) {
    if (err.status === 429) throw new Error('Đang bị giới hạn 20 lượt/phút — đợi ~30s rồi bấm lại.');
    throw err;
  }
});

// Random giọng đọc theo ngữ cảnh (chủ đề/tone) — chọn 1 giọng preset phù hợp
ipcMain.handle('voice:random', async (e, { engine, topic, tone }) => {
  const s = loadSettings();
  let voices = await voicebox.listPresetVoices(s.vbUrl, engine).catch(() => []);
  if (!voices.length) return null;
  // hỏi Gemini gợi ý giới tính phù hợp ngữ cảnh (nếu được), fallback random
  let prefer = null;
  try {
    const g = await gemini.generateText({
      apiKey: s.apiKey, model: s.textModel, temperature: 0.7, maxOutputTokens: 10, thinkingBudget: 0, retries: 0,
      systemInstruction: 'Chỉ trả về 1 từ: male hoặc female.',
      userPrompt: `Chủ đề: "${topic || ''}", tone: "${tone || ''}". Giọng kể chuyện phù hợp hơn là male hay female? Chỉ in 1 từ.`,
    });
    prefer = /female/i.test(g) ? 'female' : /male/i.test(g) ? 'male' : null;
  } catch {}
  let pool = prefer ? voices.filter(v => (v.gender || '').toLowerCase().startsWith(prefer[0])) : voices;
  if (!pool.length) pool = voices;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  return { ...pick, engine, prefer };
});
