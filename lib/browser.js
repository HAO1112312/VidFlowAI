// Tự động hoá Google Flow bằng Playwright + Chrome thật (giữ phiên đăng nhập Gemini Pro).
// Hỗ trợ đa luồng (nhiều tab), chế độ cửa sổ ẩn/thu nhỏ. Selector gom vào SELECTORS để dễ chỉnh.
const { chromium } = require('playwright-core');
const path = require('path');
const fs = require('fs');

const FLOW_URL = 'https://labs.google/fx/vi/tools/flow';
const TARGETS = {
  flow: 'https://labs.google/fx/vi/tools/flow',
  whisk: 'https://labs.google/fx/vi/tools/whisk',
  imagefx: 'https://labs.google/fx/vi/tools/image-fx',
};

// ====== SELECTORS (chỉnh ở đây khi Flow đổi giao diện) ======
const SELECTORS = {
  promptBox: [
    '[data-slate-editor="true"]',
    'div[role="textbox"][contenteditable="true"]',
    '[contenteditable="true"][aria-multiline="true"]',
    'textarea[placeholder*="Generate" i]',
    'textarea[placeholder]',
    'div[contenteditable="true"]',
    'textarea',
  ],
  submitBtn: [
    'button:not([aria-disabled="true"]):has(i:text-is("arrow_forward"))',
    'button:has(i:text-is("arrow_forward"))',
    'button[aria-label*="Generate" i]',
    'button[aria-label*="Send" i]',
    'button[type="submit"]',
  ],
  fileInput: 'input[type="file"]',
  addIngredientBtn: [
    'button[aria-label*="ingredient" i]',
    'button[aria-label*="reference" i]',
    'button[aria-label*="add" i]',
  ],
  newProjectBtn: [
    'button:has-text("Dự án mới")',
    'button:has-text("New project")',
  ],
  agentToggle: [
    'button:has(span:text-is("Tác nhân"))',
    'button:has-text("Tác nhân")',
    'button:has(span:text-is("Agent"))',
  ],
  // nút mở popup model/số ảnh (hiện "🍌 Nano Banana 2 … 1x/2x")
  modelMenuBtn: [
    'button[aria-haspopup="menu"]:has-text("Nano Banana")',
    'button[aria-haspopup="menu"]:has-text("Banana")',
  ],
  // tab chọn số ảnh "1x" (mỗi prompt 1 ảnh)
  oneXTab: [
    'button[role="tab"]:text-is("1x")',
    'button[role="tab"]:has-text("1x")',
    '.flow_tab_slider_trigger:has-text("1x")',
  ],
  resultImg: 'img',
  downloadBtn: [
    'button[aria-label*="Download" i]',
    'button[aria-label*="download" i]',
    'a[download]',
  ],
  // nút mở menu (more_vert) để lấy "Tải dự án xuống"
  menuTrigger: [
    'button:has(i:text-is("more_vert"))',
    'button[aria-haspopup="menu"]',
    'button[aria-label*="Tuỳ chọn" i]',
    'button[aria-label*="Khác" i]',
  ],
  // menu item tải cả dự án .zip
  downloadProjectItem: [
    'button[role="menuitem"]:has-text("Tải dự án xuống")',
    'button:has-text("Tải dự án xuống")',
    'button[role="menuitem"]:has-text("Download project")',
    'button:has-text("Download project")',
  ],
};

let context = null;
let targetUrl = FLOW_URL;
let stopFlag = false;

function isOpen() { return !!(context && context.pages().length); }
function mainPage() { return context ? context.pages()[0] : null; }
function stop() { stopFlag = true; }

// Hậu tố ép ảnh nét, độ phân giải cao (cho video + thumbnail sắc nét)
const QUALITY_SUFFIX = ', ultra-detailed, sharp focus, crisp clean linework, high resolution, vivid rich colors, professional quality, 16:9 widescreen';
function buildFullPrompt(p) {
  let f = p.prompt || '';
  if (p.negative_prompt) f += `\n\nAvoid: ${p.negative_prompt}, blurry, low resolution, soft focus`;
  return f + QUALITY_SUFFIX;
}

function windowArgs(mode) {
  if (mode === 'hidden') return ['--window-position=-2400,-100', '--window-size=1100,800'];
  if (mode === 'small') return ['--window-position=20,20', '--window-size=520,420'];
  return ['--start-maximized'];
}

async function launch({ userDataDir, target = 'flow', url, windowMode = 'normal' } = {}) {
  targetUrl = url || TARGETS[target] || FLOW_URL;
  if (isOpen()) {
    const p = mainPage();
    try { await p.bringToFront(); await p.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }); } catch {}
    return { ok: true, reused: true, url: targetUrl };
  }
  fs.mkdirSync(userDataDir, { recursive: true });
  context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chrome',
    headless: false,
    viewport: null,
    acceptDownloads: true,
    args: ['--disable-blink-features=AutomationControlled', ...windowArgs(windowMode)],
  });
  try { await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://labs.google' }); } catch {}
  const p = context.pages()[0] || await context.newPage();
  await p.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  return { ok: true, reused: false, url: targetUrl };
}

async function close() {
  try { if (context) await context.close(); } catch {}
  context = null;
  return true;
}

// ===== helper theo từng page =====
async function firstVisible(page, selList) {
  const list = Array.isArray(selList) ? selList : [selList];
  for (const sel of list) {
    const els = await page.$$(sel).catch(() => []);
    for (const el of els) {
      if (await el.isVisible().catch(() => false)) return el;
    }
  }
  return null;
}

// Chờ tới khi 1 trong các selector xuất hiện & hiện rõ (load chậm)
async function waitForAny(page, selList, timeout = 15000) {
  const list = Array.isArray(selList) ? selList : [selList];
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const el = await firstVisible(page, list);
    if (el) return el;
    await page.waitForTimeout(500);
  }
  return null;
}

async function revealComposer(page) {
  for (const sel of SELECTORS.promptBox) {
    const el = await page.$(sel);
    if (el && await el.isVisible().catch(() => false)) return true;
  }
  try {
    const btn = page.getByRole('button', { name: /(^|\s)(Tạo|Create|Tạo nội dung)(\s|$)/i }).first();
    if (await btn.count()) { await btn.click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(1200); }
  } catch {}
  return false;
}

// Chuẩn bị 1 page: Dự án mới + TẮT Tác nhân (để dùng model ảnh Nano Banana)
async function prepare(page) {
  page = page || mainPage();
  if (!page) return { ok: false };
  let newProject = false, agentOff = false;
  // LUÔN về trang chủ trước (tránh dính dự án cũ của phiên trước)
  try { await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }); } catch {}
  await page.waitForTimeout(2500);

  // 1) Dự án mới — CHỜ nút xuất hiện rồi bấm
  const npBtn = await waitForAny(page, SELECTORS.newProjectBtn, 15000);
  if (npBtn) { try { await npBtn.click({ timeout: 6000 }); newProject = true; } catch {} }
  await page.waitForTimeout(2500);

  // 2) CHỜ composer (ô prompt) sẵn sàng, tối đa 25s
  await waitForAny(page, SELECTORS.promptBox, 25000);
  await revealComposer(page).catch(() => {});

  // 3) Tắt Tác nhân — CHỜ nút "Tác nhân" hiện ra (load chậm) rồi mới click
  const agentBtn = await waitForAny(page, SELECTORS.agentToggle, 15000);
  if (agentBtn) {
    try {
      const pressed = await agentBtn.getAttribute('aria-pressed').catch(() => null);
      let parentPressed = null;
      try { parentPressed = await page.locator('button:has(span:text-is("Tác nhân"))').first().getAttribute('aria-pressed'); } catch {}
      if (pressed === 'true' || parentPressed === 'true') { await agentBtn.click({ timeout: 3000 }); agentOff = true; await page.waitForTimeout(1000); }
      else { agentOff = true; }
    } catch {}
  }

  // 4) Đặt số ảnh mỗi prompt = 1x (tránh Flow tạo 2 ảnh/lệnh)
  let oneX = false;
  try {
    const modelBtn = await waitForAny(page, SELECTORS.modelMenuBtn, 8000);
    if (modelBtn) {
      await modelBtn.click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(900);
      const tab = await waitForAny(page, SELECTORS.oneXTab, 4000);
      if (tab) {
        const sel = await tab.getAttribute('aria-selected').catch(() => null);
        if (sel !== 'true') await tab.click({ timeout: 3000 }).catch(() => {});
        oneX = true;
      }
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(500);
    }
  } catch {}

  return { ok: true, newProject, agentOff, oneX };
}

async function setReference(page, imagePath) {
  if (!imagePath || !fs.existsSync(imagePath)) return false;
  let fileInput = await page.$(SELECTORS.fileInput);
  if (!fileInput) {
    const addBtn = await firstVisible(page, SELECTORS.addIngredientBtn);
    if (addBtn) { await addBtn.click().catch(() => {}); await page.waitForTimeout(800); }
    fileInput = await page.$(SELECTORS.fileInput);
  }
  if (!fileInput) return false;
  await fileInput.setInputFiles(imagePath);
  await page.waitForTimeout(1500);
  return true;
}

async function countImages(page) {
  return page.$$eval(SELECTORS.resultImg, els => els.filter(e => (e.naturalWidth || 0) > 150).length).catch(() => 0);
}

// Đếm số thông báo lỗi "hoạt động bất thường / Không thành công"
async function errorCount(page) {
  return page.locator('text=/hoạt động bất thường|Không thành công|unusual activity|something went wrong/i').count().catch(() => 0);
}

// Tạo 1 ảnh trên 1 page cụ thể
async function generate(page, { prompt, referenceImagePath, downloadDir, filename, autoDownload = true, timeoutMs = 180000 }) {
  fs.mkdirSync(downloadDir, { recursive: true });
  await revealComposer(page).catch(() => {});
  if (referenceImagePath) { await setReference(page, referenceImagePath).catch(() => {}); }

  const box = await waitForAny(page, SELECTORS.promptBox, 15000);
  if (!box) throw new Error('Không tìm thấy ô nhập prompt (chạy Dò DOM để lấy selector đúng).');

  // Nhập prompt bằng PASTE (ổn định hơn gõ trên Slate), kiểm tra lại nội dung
  let okInput = false;
  for (let attempt = 0; attempt < 2 && !okInput; attempt++) {
    await box.click();
    await page.waitForTimeout(150);
    await page.keyboard.press('Control+A').catch(() => {});
    await page.keyboard.press('Delete').catch(() => {});
    await page.waitForTimeout(120);
    try {
      await page.evaluate(t => navigator.clipboard.writeText(t), prompt);
      await page.keyboard.press('Control+V');
    } catch {
      await page.keyboard.type(prompt, { delay: 4 });
    }
    await page.waitForTimeout(350);
    const got = ((await box.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    const want = prompt.replace(/\s+/g, ' ').trim().slice(0, 25);
    if (got && want && got.includes(want)) okInput = true;
  }
  if (!okInput) throw new Error('Không nhập được prompt đúng vào ô (Slate editor).');

  const before = await countImages(page);
  const beforeErr = await errorCount(page);

  const btn = await waitForAny(page, SELECTORS.submitBtn, 6000);
  if (btn) await btn.click().catch(() => page.keyboard.press('Enter'));
  else await page.keyboard.press('Enter');

  // chờ ô prompt trống = Flow đã nhận prompt (tránh nhầm/đúp)
  await page.waitForFunction((sels) => {
    for (const s of sels) { const el = document.querySelector(s); if (el) return ((el.innerText || el.value || '').trim().length === 0); }
    return true;
  }, SELECTORS.promptBox, { timeout: 8000 }).catch(() => {});

  // KHOAN báo lỗi: ảnh cần thời gian render → chờ một lúc trước khi bắt đầu check
  await page.waitForTimeout(7000);

  const deadline = Date.now() + timeoutMs;
  let appeared = false, errStreak = 0;
  while (Date.now() < deadline) {
    // ưu tiên: ảnh đã xong chưa?
    if ((await countImages(page)) > before) { appeared = true; break; }
    // chỉ coi là bị chặn khi lỗi xuất hiện LIÊN TỤC ~3 lần (tránh báo nhầm lúc đang render)
    if ((await errorCount(page)) > beforeErr) {
      errStreak++;
      if (errStreak >= 3) throw new Error('Google chặn (hoạt động bất thường) — chậm lại / giảm luồng.');
    } else { errStreak = 0; }
    await page.waitForTimeout(2500);
  }
  if (!appeared) throw new Error('Hết thời gian chờ ảnh (model chậm hoặc bị chặn).');
  await page.waitForTimeout(1500);

  if (!autoDownload) return null;

  const safe = String(filename).replace(/[\\/:*?"<>|]/g, '_');
  const outPath = path.join(downloadDir, `${safe}.png`);

  const dlBtn = await firstVisible(page, SELECTORS.downloadBtn);
  if (dlBtn) {
    try {
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 20000 }),
        dlBtn.click(),
      ]);
      await download.saveAs(outPath);
      return outPath;
    } catch { /* fallback */ }
  }

  const src = await page.$$eval(SELECTORS.resultImg, els => {
    const big = els.filter(e => (e.naturalWidth || 0) > 150).sort((a, b) => (b.naturalWidth * b.naturalHeight) - (a.naturalWidth * a.naturalHeight))[0];
    return big ? big.src : null;
  }).catch(() => null);
  if (!src) throw new Error('Tạo được ảnh nhưng không lấy được file (cần selector nút Download).');

  let buf;
  if (src.startsWith('data:')) buf = Buffer.from(src.split(',')[1], 'base64');
  else { const resp = await page.request.get(src); buf = Buffer.from(await resp.body()); }
  fs.writeFileSync(outPath, buf);
  return outPath;
}

// Tải cả dự án dạng .zip rồi giải nén vào destDir. thumbCount: số ảnh cuối là thumbnail → tách riêng.
async function downloadProject(page, destDir, prefix = 'project', thumbCount = 0) {
  fs.mkdirSync(destDir, { recursive: true });
  let item = null;
  // mở menu chứa "Tải dự án xuống"
  for (const tsel of SELECTORS.menuTrigger) {
    const trigs = await page.$$(tsel).catch(() => []);
    for (const trig of trigs) {
      if (!(await trig.isVisible().catch(() => false))) continue;
      try { await trig.click({ timeout: 2000 }); } catch { continue; }
      await page.waitForTimeout(600);
      for (const isel of SELECTORS.downloadProjectItem) {
        const mi = page.locator(isel).first();
        if (await mi.count().catch(() => 0)) { item = mi; break; }
      }
      if (item) break;
      await page.keyboard.press('Escape').catch(() => {});
    }
    if (item) break;
  }
  if (!item) throw new Error('Không tìm thấy nút "Tải dự án xuống" (selector menu cần chỉnh).');

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 180000 }),
    item.click(),
  ]);
  const zipPath = path.join(destDir, `_${prefix}.zip`);
  await download.saveAs(zipPath);

  // giải nén
  try {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(zipPath);
    zip.extractAllTo(destDir, true);
    // Flow xuất 2 ảnh/lệnh (tên gốc + "_2"/"_3"). Bỏ bản biến thể nếu đã có bản gốc → 1 ảnh/cảnh.
    let removed = 0;
    try {
      const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
        .flatMap(d => d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
      const files = walk(destDir).filter(f => /\.(jpe?g|png|webp)$/i.test(f));
      const set = new Set(files.map(f => f.toLowerCase()));
      for (const f of files) {
        const m = f.match(/^(.*)_(\d{1,2})(\.(?:jpe?g|png|webp))$/i);
        if (m && set.has((m[1] + m[3]).toLowerCase())) { try { fs.unlinkSync(f); removed++; } catch {} }
      }
    } catch {}
    // Tách ảnh thumbnail: số ảnh TẠO CUỐI CÙNG (theo thời gian sửa file) = thumbnail → chuyển vào _thumbnail/
    let thumbs = 0;
    if (thumbCount > 0) {
      try {
        const imgs = fs.readdirSync(destDir)
          .filter(f => /\.(jpe?g|png|webp)$/i.test(f))
          .map(f => ({ f, full: path.join(destDir, f), mt: (fs.statSync(path.join(destDir, f)).mtimeMs) }))
          .sort((a, b) => a.mt - b.mt);
        const pick = imgs.slice(-thumbCount);
        if (pick.length) {
          const tdir = path.join(destDir, '_thumbnail');
          fs.mkdirSync(tdir, { recursive: true });
          pick.forEach((it, i) => { try { fs.renameSync(it.full, path.join(tdir, `thumbnail_${i + 1}${path.extname(it.f)}`)); thumbs++; } catch {} });
        }
      } catch {}
    }
    return { zipPath, extracted: true, removed, thumbs };
  } catch (e) {
    return { zipPath, extracted: false, error: e.message };
  }
}

// Đảm bảo có n tab (page) cùng phiên đăng nhập
async function getWorkerPages(n) {
  if (!context) throw new Error('Chưa mở trình duyệt');
  while (context.pages().length < n) {
    const pg = await context.newPage();
    await pg.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await pg.waitForTimeout(800);
  }
  return context.pages().slice(0, n);
}

// Chỉ GỬI 1 prompt (không chờ ảnh xong) — dùng cho chế độ "gửi hết rồi mới chờ"
async function submitOne(page, prompt) {
  await revealComposer(page).catch(() => {});
  const box = await waitForAny(page, SELECTORS.promptBox, 15000);
  if (!box) throw new Error('Không tìm thấy ô nhập prompt');
  let okInput = false;
  for (let a = 0; a < 2 && !okInput; a++) {
    await box.click();
    await page.waitForTimeout(150);
    await page.keyboard.press('Control+A').catch(() => {});
    await page.keyboard.press('Delete').catch(() => {});
    await page.waitForTimeout(120);
    try { await page.evaluate(t => navigator.clipboard.writeText(t), prompt); await page.keyboard.press('Control+V'); }
    catch { await page.keyboard.type(prompt, { delay: 4 }); }
    await page.waitForTimeout(350);
    const got = ((await box.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    const want = prompt.replace(/\s+/g, ' ').trim().slice(0, 25);
    if (got && want && got.includes(want)) okInput = true;
  }
  if (!okInput) throw new Error('Không nhập được prompt vào ô');
  const btn = await waitForAny(page, SELECTORS.submitBtn, 6000);
  if (btn) await btn.click().catch(() => page.keyboard.press('Enter'));
  else await page.keyboard.press('Enter');
  // chờ ô trống = Flow đã nhận prompt (KHÔNG chờ ảnh)
  await page.waitForFunction((sels) => {
    for (const s of sels) { const el = document.querySelector(s); if (el) return ((el.innerText || el.value || '').trim().length === 0); }
    return true;
  }, SELECTORS.promptBox, { timeout: 12000 }).catch(() => {});
  return true;
}

// Chờ Flow tạo xong tất cả: đợi đến khi số ảnh ổn định (không tăng) hoặc đạt mong đợi
async function waitAllDone(page, expected, maxWait, onTick) {
  const deadline = Date.now() + maxWait;
  let last = -1, lastChange = Date.now();
  await page.waitForTimeout(8000);
  while (Date.now() < deadline && !stopFlag) {
    const c = await countImages(page);
    if (c !== last) { last = c; lastChange = Date.now(); if (onTick) onTick(c); }
    // đủ ảnh (Flow x2 nên thường ≥ expected) và ổn định 20s → xong
    if (c >= expected && Date.now() - lastChange > 20000) break;
    // không tăng suốt 45s mà đã có ảnh → coi như xong
    if (c > 0 && Date.now() - lastChange > 45000) break;
    await page.waitForTimeout(3000);
  }
  return last;
}

// ===== Batch đa luồng =====
async function autoGenerate({ prompts, outputDir, consistency = true, downloadMode = 'zip', concurrency = 1, retry = true, thumbCount = 0, onProgress = () => {} }) {
  stopFlag = false;
  if (!isOpen()) throw new Error('Chưa mở trình duyệt — bấm "Tự động tạo" để mở.');
  fs.mkdirSync(outputDir, { recursive: true });

  const total = prompts.length;
  const N = Math.max(1, Math.min(parseInt(concurrency, 10) || 1, 4));
  const perImage = downloadMode === 'image'; // 'zip' = tải cả dự án sau khi xong

  // ===== CHẾ ĐỘ "FIRE": gửi hết prompt (giãn cách) rồi mới chờ tạo xong + tải zip =====
  // Áp dụng cho zip + không đồng bộ (mặc định). Tránh check sớm gây báo lỗi nhầm.
  if (!perImage && !consistency) {
    const page = (await getWorkerPages(1))[0];
    try { const pr = await prepare(page); onProgress({ type: 'prepared', newProject: pr.newProject, agentOff: pr.agentOff, oneX: pr.oneX }); }
    catch (e) { onProgress({ type: 'error', index: -1, error: 'Chuẩn bị lỗi: ' + e.message }); }

    let submitted = 0, failed = 0;
    for (let i = 0; i < total; i++) {
      if (stopFlag) break;
      const p = prompts[i];
      const full = buildFullPrompt(p);
      onProgress({ type: 'start', index: i });
      try { await submitOne(page, full); submitted++; onProgress({ type: 'submitted', index: i, submitted }); }
      catch (err) { failed++; onProgress({ type: 'error', index: i, error: err.message }); }
      if (stopFlag) break;
      // GIÃN CÁCH: cứ 2 prompt liên tiếp thì nghỉ ~10s, còn lại nghỉ ngắn — né "bất thường"
      if ((i + 1) % 2 === 0) await page.waitForTimeout(9000 + Math.floor(Math.random() * 3000));
      else await page.waitForTimeout(2500 + Math.floor(Math.random() * 1500));
    }

    if (!stopFlag) {
      onProgress({ type: 'waiting-all', submitted });
      await waitAllDone(page, submitted, 15 * 60 * 1000, (c) => onProgress({ type: 'gen-count', count: c }));
      onProgress({ type: 'zip-start' });
      try {
        const r = await downloadProject(page, outputDir, 'flow', thumbCount);
        onProgress({ type: 'zip-done', tab: 1, zip: r.zipPath, extracted: r.extracted, removed: r.removed, thumbs: r.thumbs, error: r.error });
      } catch (e) { onProgress({ type: 'zip-error', tab: 1, error: e.message }); }
    }
    onProgress({ type: stopFlag ? 'stopped' : 'finished', done: submitted, ok: submitted, failed, total });
    return { done: submitted, ok: submitted, failed };
  }

  const pages = await getWorkerPages(N);

  let anchorPath = null, ok = 0, failed = 0, done = 0;
  const fnameFor = (p, i) => `${String(i + 1).padStart(3, '0')}_part${p.part || 0}_${String(p.title || ('scene' + (i + 1))).replace(/[\\/:*?"<>|]/g, '_').slice(0, 50)}`;

  const MAX_TRY = retry ? 3 : 1; // tắt retry = mỗi câu lệnh gửi đúng 1 lần
  const runOne = async (pg, i) => {
    const p = prompts[i];
    onProgress({ type: 'start', index: i });
    const full = buildFullPrompt(p);
    for (let attempt = 1; attempt <= MAX_TRY; attempt++) {
      if (stopFlag) return null;
      try {
        const sp = await generate(pg, {
          prompt: full,
          referenceImagePath: (consistency && anchorPath) ? anchorPath : null,
          downloadDir: outputDir, filename: fnameFor(p, i), autoDownload: perImage,
        });
        ok++; done++; onProgress({ type: 'done', index: i, path: sp || null });
        return sp;
      } catch (err) {
        if (attempt < MAX_TRY) {
          // lỗi (thường do bị chặn) → nghỉ lâu hơn rồi thử lại
          onProgress({ type: 'retry', index: i, attempt, error: err.message });
          await pg.waitForTimeout(8000 + attempt * 8000);
        } else {
          failed++; done++; onProgress({ type: 'error', index: i, error: err.message });
          return null;
        }
      }
    }
    return null;
  };

  // chuẩn bị từng tab 1 lần
  for (const pg of pages) {
    if (stopFlag) break;
    try { const pr = await prepare(pg); onProgress({ type: 'prepared', newProject: pr.newProject, agentOff: pr.agentOff, oneX: pr.oneX }); }
    catch (e) { onProgress({ type: 'error', index: -1, error: 'Chuẩn bị lỗi: ' + e.message }); }
  }

  let startIdx = 0;
  // đồng bộ: tạo ảnh #1 trước (LUÔN tải về để làm tham chiếu, kể cả chế độ zip), rồi bung song song
  if (consistency && total > 0 && !stopFlag) {
    const p0 = prompts[0];
    onProgress({ type: 'start', index: 0 });
    const full0 = buildFullPrompt(p0);
    try {
      const sp = await generate(pages[0], { prompt: full0, downloadDir: outputDir, filename: fnameFor(p0, 0), autoDownload: true });
      if (sp) anchorPath = sp;
      ok++; done++; onProgress({ type: 'done', index: 0, path: sp || null });
    } catch (err) { failed++; done++; onProgress({ type: 'error', index: 0, error: err.message }); }
    startIdx = 1;
  }

  let cursor = startIdx;
  const worker = async (pg) => {
    while (!stopFlag) {
      const i = cursor++;
      if (i >= total) break;
      await runOne(pg, i);
      await pg.waitForTimeout(1500 + Math.floor(Math.random() * 1500)); // nghỉ kiểu người dùng để tránh bị chặn
    }
  };
  await Promise.all(pages.map(pg => worker(pg)));

  // chế độ zip: tải cả dự án mỗi tab rồi giải nén
  if (!perImage && !stopFlag) {
    onProgress({ type: 'zip-start' });
    for (let k = 0; k < pages.length; k++) {
      try {
        const r = await downloadProject(pages[k], outputDir, `flow-tab${k + 1}`);
        onProgress({ type: 'zip-done', tab: k + 1, zip: r.zipPath, extracted: r.extracted, error: r.error });
      } catch (e) { onProgress({ type: 'zip-error', tab: k + 1, error: e.message }); }
    }
  }

  onProgress({ type: stopFlag ? 'stopped' : 'finished', done, ok, failed, total });
  return { done, ok, failed };
}

// ===== status / probe (dùng tab chính) =====
async function status() {
  const page = mainPage();
  if (!page) return { open: false, ready: false, url: null };
  await revealComposer(page).catch(() => {});
  let ready = false;
  for (const sel of SELECTORS.promptBox) {
    const el = await page.$(sel);
    if (el && await el.isVisible().catch(() => false)) { ready = true; break; }
  }
  return { open: true, ready, url: page.url() };
}

async function probe() {
  const page = mainPage();
  if (!page) return { error: 'Chưa mở trình duyệt' };
  return page.evaluate(() => {
    const pick = (el) => ({
      tag: el.tagName.toLowerCase(), type: el.getAttribute('type') || '',
      placeholder: el.getAttribute('placeholder') || '', aria: el.getAttribute('aria-label') || '',
      text: (el.innerText || el.value || '').slice(0, 40), visible: !!(el.offsetWidth || el.offsetHeight),
    });
    const q = (s) => Array.from(document.querySelectorAll(s)).map(pick);
    return {
      url: location.href,
      textareas: q('textarea'), editables: q('[contenteditable="true"]'),
      fileInputs: q('input[type="file"]'), buttons: q('button').filter(b => b.aria || b.text).slice(0, 40),
    };
  });
}

module.exports = { launch, close, status, probe, prepare, generate, autoGenerate, downloadProject, stop, SELECTORS, FLOW_URL };
