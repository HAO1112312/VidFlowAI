const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const state = {
  settings: null,
  title: '',
  script: '',
  prompts: [],      // {index, part, title, prompt, negative_prompt}
  outDir: '',
  refImage: null,   // {mimeType, data} ảnh #1 cho consistency
  stop: false,
  running: false,
};

// ---------- Toast ----------
let toastTimer;
function toast(msg, kind = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast ' + kind;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, kind === 'err' ? 6000 : 3000);
}

// ---------- Navigation ----------
function goStep(n) {
  $$('.panel').forEach(p => p.classList.toggle('active', p.dataset.panel == n));
  $$('.step').forEach(s => s.classList.toggle('active', s.dataset.step == n));
  $('.main').scrollTo({ top: 0 });
}
function markDone(n) {
  const s = $(`.step[data-step="${n}"]`);
  if (s) s.classList.add('done');
}
$$('.step').forEach(s => s.addEventListener('click', () => goStep(s.dataset.step)));
$$('[data-goto]').forEach(b => b.addEventListener('click', () => goStep(b.dataset.goto)));

// ---------- Settings ----------
async function loadSettings() {
  state.settings = await window.api.getSettings();
  $('#apiKey').value = state.settings.apiKey || '';
  $('#textModel').value = state.settings.textModel || 'gemini-2.5-flash';
  $('#imageModel').value = state.settings.imageModel || 'gemini-2.5-flash-image';
  $('#concurrency').value = state.settings.concurrency || 3;
  $('#consistency').checked = state.settings.consistency !== false;
  if (state.settings.outputDir) { state.outDir = state.settings.outputDir; }
  $('#vbUrl').value = state.settings.vbUrl || 'http://127.0.0.1:17493';
  refreshKeyStatus();
  vbInit();
}
function refreshKeyStatus() {
  const el = $('#keyStatus');
  if (state.settings && state.settings.apiKey) {
    el.textContent = '● API key đã lưu';
    el.classList.add('ok');
  } else {
    el.textContent = '● Chưa có API key';
    el.classList.remove('ok');
  }
}
$('#openSettings').addEventListener('click', () => { $('#settingsModal').hidden = false; cudaRefresh(); });
$('#closeSettings').addEventListener('click', () => { $('#settingsModal').hidden = true; });
$('#saveSettings').addEventListener('click', async () => {
  state.settings = await window.api.saveSettings({
    apiKey: $('#apiKey').value.trim(),
    textModel: $('#textModel').value.trim() || 'gemini-2.5-flash',
    imageModel: $('#imageModel').value.trim() || 'gemini-2.5-flash-image',
    concurrency: parseInt($('#concurrency').value, 10) || 3,
    consistency: $('#consistency').checked,
    vbUrl: $('#vbUrl').value.trim() || 'http://127.0.0.1:17493',
  });
  refreshKeyStatus();
  $('#settingsModal').hidden = true;
  toast('Đã lưu cài đặt', 'ok');
  vbInit();
});
$('#testKey').addEventListener('click', async () => {
  const r = $('#testResult');
  r.textContent = 'Đang kiểm tra...';
  try {
    await window.api.testKey({ apiKey: $('#apiKey').value.trim(), textModel: $('#textModel').value.trim() || 'gemini-2.5-flash' });
    r.textContent = '✓ Key hợp lệ';
    r.style.color = 'var(--green)';
  } catch (e) {
    r.textContent = '✗ ' + e.message;
    r.style.color = 'var(--red)';
  }
});

function requireKey() {
  if (!state.settings || !state.settings.apiKey) {
    toast('Hãy nhập Gemini API key trong Cài đặt trước', 'err');
    $('#settingsModal').hidden = false;
    return false;
  }
  return true;
}

// ---------- Step 1 → Script ----------
async function genScript() {
  if (!requireKey()) return;
  const topic = $('#topic').value.trim();
  if (!topic) { toast('Nhập chủ đề trước đã', 'err'); return; }
  $('#consistency').checked; // sync handled below
  await window.api.saveSettings({ consistency: $('#consistency').checked });
  state.settings.consistency = $('#consistency').checked;

  const btn = $('#genScript');
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = 'Đang tạo kịch bản…';
  try {
    const r = await window.api.generateScript({
      topic,
      length: $('#length').value,
      tone: $('#tone').value,
      niche: $('#niche').value,
    });
    state.title = r.title;
    state.script = r.script;
    $('#scriptTitle').value = r.title;
    $('#scriptBody').value = r.script;
    markDone(1);
    saveProject();
    goStep(2);
    toast('Đã tạo kịch bản', 'ok');
  } catch (e) {
    toast('Lỗi tạo kịch bản: ' + e.message, 'err');
  } finally {
    btn.disabled = false; btn.textContent = old;
  }
}
$('#genScript').addEventListener('click', genScript);
$('#regenScript').addEventListener('click', genScript);

// ---------- Step 2 → Prompts ----------
async function genPrompts() {
  if (!requireKey()) return;
  state.title = $('#scriptTitle').value.trim();
  state.script = $('#scriptBody').value.trim();
  if (!state.script) { toast('Chưa có kịch bản', 'err'); return; }

  const btn = $('#genPrompts');
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = 'Đang sinh prompt…';
  try {
    const r = await window.api.generatePrompts({
      script: state.script,
      total: parseInt($('#total').value, 10) || 30,
      mode: $('#mode').value,
      sceneType: $('#sceneType').value,
      textLabels: $('#textLabels').value,
      niche: $('#niche').value,
    });
    state.prompts = r.images;
    $('#distInfo').textContent = `${r.distribution} — mỗi prompt = 1 ảnh. Có thể sửa từng prompt.`;
    renderPrompts();
    markDone(2);
    saveProject();
    goStep(3);
    toast(`Đã sinh ${r.images.length} prompt`, 'ok');
  } catch (e) {
    toast('Lỗi sinh prompt: ' + e.message, 'err');
  } finally {
    btn.disabled = false; btn.textContent = old;
  }
}
$('#genPrompts').addEventListener('click', genPrompts);
$('#regenPrompts').addEventListener('click', genPrompts);

function renderPrompts() {
  const list = $('#promptList');
  list.innerHTML = '';
  state.prompts.forEach((p, i) => {
    const card = document.createElement('div');
    card.className = 'prompt-card';
    card.innerHTML = `
      <div class="prompt-head">
        <span class="badge">#${i + 1}</span>
        <span class="badge part">Part ${p.part || '-'}</span>
        <span class="ptitle">${escapeHtml(p.title || '')}</span>
      </div>
      <textarea class="p-prompt" data-i="${i}">${escapeHtml(p.prompt || '')}</textarea>
      <div class="neg"><span>Negative:</span>
        <textarea class="p-neg" data-i="${i}" rows="2">${escapeHtml(p.negative_prompt || '')}</textarea>
      </div>`;
    list.appendChild(card);
  });
  list.querySelectorAll('.p-prompt').forEach(t => t.addEventListener('input', e => { state.prompts[e.target.dataset.i].prompt = e.target.value; }));
  list.querySelectorAll('.p-neg').forEach(t => t.addEventListener('input', e => { state.prompts[e.target.dataset.i].negative_prompt = e.target.value; }));
}
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function sanitize(s) { return String(s).replace(/[\\/:*?"<>|'`]/g, '_').slice(0, 60).trim() || 'images'; }

// ---------- Step 3 → 4 (bán tự động: bàn giao sang Flow) ----------
$('#goGenerate').addEventListener('click', () => {
  if (!state.prompts.length) { toast('Chưa có prompt', 'err'); return; }
  state.done = new Set();
  state.focusIndex = 0;
  markDone(3);
  goStep(4);
  renderFlow();
});

// Mở công cụ web
$('#openFlow').addEventListener('click', () => window.api.openExternal('https://labs.google/fx/tools/flow'));
$('#openGemini').addEventListener('click', () => window.api.openExternal('https://gemini.google.com/app'));
$('#openWhisk').addEventListener('click', () => window.api.openExternal('https://labs.google/fx/tools/whisk'));

// Lưu prompt + kịch bản ra file (tham chiếu khi dán vào Flow)
$('#savePrompts').addEventListener('click', async () => {
  const d = await window.api.chooseFolder();
  if (!d) return;
  const full = `${d}\\${sanitize(state.title || 'bible-flow')}`;
  await window.api.ensureDir(full);
  const txt = state.prompts.map((p, i) =>
    `=== IMAGE ${i + 1} | Part ${p.part || '-'} | ${p.title || ''} ===\n${p.prompt}\n\n[Negative] ${p.negative_prompt || ''}\n`
  ).join('\n');
  await window.api.saveText({ folder: full, filename: '_prompts.txt', content: txt });
  await window.api.saveText({ folder: full, filename: '_prompts.json', content: JSON.stringify(state.prompts, null, 2) });
  await window.api.saveText({ folder: full, filename: '_script.txt', content: `${state.title}\n\n${state.script}` });
  toast('Đã lưu prompt + kịch bản', 'ok');
  window.api.openFolder(full);
});

async function copyPrompt(i, withNeg = false) {
  const p = state.prompts[i];
  let text = p.prompt || '';
  if (withNeg && p.negative_prompt) text += `\n\nAvoid: ${p.negative_prompt}`;
  await window.api.copyText(text);
  toast(`Đã copy prompt #${i + 1}`, 'ok');
}

function toggleDone(i, val) {
  if (val) state.done.add(i); else state.done.delete(i);
  updateFlowProgress();
  // cập nhật trạng thái card trong list
  const card = $(`#fcard-${i}`);
  if (card) card.classList.toggle('done', state.done.has(i));
  const cb = card && card.querySelector('.done-cb');
  if (cb) cb.checked = state.done.has(i);
}

function updateFlowProgress() {
  const total = state.prompts.length;
  const done = state.done.size;
  $('#progFill').style.width = total ? `${(done / total) * 100}%` : '0%';
  $('#progText').textContent = `${done} / ${total} đã tạo`;
  if (done === total && total > 0) { markDone(4); }
}

function renderFocus() {
  const i = state.focusIndex;
  const p = state.prompts[i];
  const card = $('#focusCard');
  if (!p) { card.innerHTML = ''; return; }
  card.innerHTML = `
    <div class="focus-head">
      <span class="badge big">Đang làm: #${i + 1} / ${state.prompts.length}</span>
      <span class="badge part">Part ${p.part || '-'}</span>
      <span class="ptitle">${escapeHtml(p.title || '')}</span>
    </div>
    <div class="focus-prompt" id="focusPrompt">${escapeHtml(p.prompt || '')}</div>
    ${p.negative_prompt ? `<div class="focus-neg"><b>Negative:</b> ${escapeHtml(p.negative_prompt)}</div>` : ''}
    <div class="focus-actions">
      <button class="btn ghost" id="focusPrev" ${i === 0 ? 'disabled' : ''}>‹ Trước</button>
      <button class="btn" id="focusCopy">📋 Copy prompt</button>
      <button class="btn primary" id="focusNext">✓ Copy &amp; tiếp theo →</button>
      <span class="spacer"></span>
      <button class="btn ghost" id="focusEnd" ${i >= state.prompts.length - 1 ? 'disabled' : ''}>Cuối ›</button>
    </div>`;
  $('#focusCopy').onclick = () => copyPrompt(i);
  $('#focusPrev').onclick = () => { state.focusIndex = Math.max(0, i - 1); renderFocus(); scrollFocus(); };
  $('#focusEnd').onclick = () => { state.focusIndex = state.prompts.length - 1; renderFocus(); scrollFocus(); };
  $('#focusNext').onclick = async () => {
    await copyPrompt(i);
    toggleDone(i, true);
    if (i < state.prompts.length - 1) { state.focusIndex = i + 1; renderFocus(); scrollFocus(); }
    else toast('Đã copy prompt cuối cùng 🎉', 'ok');
  };
}
function scrollFocus() {
  const el = $(`#fcard-${state.focusIndex}`);
  if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function renderFlow() {
  renderFocus();
  updateFlowProgress();
  const list = $('#flowList');
  list.innerHTML = '';
  state.prompts.forEach((p, i) => {
    const card = document.createElement('div');
    card.className = 'prompt-card' + (state.done.has(i) ? ' done' : '');
    card.id = `fcard-${i}`;
    card.innerHTML = `
      <div class="prompt-head">
        <label class="done-wrap"><input type="checkbox" class="done-cb" data-i="${i}" ${state.done.has(i) ? 'checked' : ''}/></label>
        <span class="badge">#${i + 1}</span>
        <span class="badge part">Part ${p.part || '-'}</span>
        <span class="ptitle">${escapeHtml(p.title || '')}</span>
        <button class="btn tiny copy-btn" data-i="${i}">📋 Copy</button>
      </div>
      <div class="prompt-text">${escapeHtml(p.prompt || '')}</div>
      ${p.negative_prompt ? `<div class="neg"><span>Negative:</span> ${escapeHtml(p.negative_prompt)}</div>` : ''}`;
    list.appendChild(card);
  });
  list.querySelectorAll('.copy-btn').forEach(b => b.addEventListener('click', () => copyPrompt(parseInt(b.dataset.i, 10))));
  list.querySelectorAll('.done-cb').forEach(cb => cb.addEventListener('change', e => toggleDone(parseInt(e.target.dataset.i, 10), e.target.checked)));
}

// ---------- VoiceBox (giọng đọc) ----------
async function vbInit() {
  const st = $('#vbStatus');
  st.textContent = '● Đang kiểm tra…'; st.className = 'vb-status';
  try {
    const h = await window.api.vbHealth();
    st.textContent = `● Đã kết nối (${h.backend_variant || h.backend_type || 'ok'})`;
    st.classList.add('ok');
    await Promise.all([vbLoadProfiles(), vbLoadVoices($('#vbEngine').value)]);
  } catch (e) {
    st.textContent = '● Không kết nối được VoiceBox';
    st.classList.add('err');
  }
}

async function vbLoadProfiles() {
  const sel = $('#vbProfile');
  try {
    const profiles = await window.api.vbProfiles();
    state.vbProfiles = profiles;
    if (!profiles.length) { sel.innerHTML = '<option value="">(chưa có profile nào — tạo trong VoiceBox)</option>'; return; }
    sel.innerHTML = profiles.map(p => `<option value="${p.id}">${escapeHtml(p.name)} · ${p.engine}${p.language ? ' · ' + p.language : ''}</option>`).join('');
  } catch (e) {
    sel.innerHTML = '<option value="">(lỗi tải profile)</option>';
  }
}
async function vbLoadVoices(engine) {
  const sel = $('#vbVoice');
  if (!engine) { sel.innerHTML = '<option value="">— chọn engine —</option>'; return; }
  sel.innerHTML = '<option value="">đang tải…</option>';
  try {
    const voices = await window.api.vbPresets(engine);
    state.vbVoices = voices;
    if (!voices.length) {
      sel.innerHTML = '<option value="">(engine này không có giọng preset — dùng profile có sẵn bên dưới)</option>';
      return;
    }
    const lang = $('#vbLang').value;
    sel.innerHTML = voices.map(v => `<option value="${v.voice_id}">${escapeHtml(v.name)} · ${v.gender || ''} · ${v.language}</option>`).join('');
    // ưu tiên chọn giọng khớp ngôn ngữ đang chọn
    const match = voices.find(v => v.language === lang);
    if (match) sel.value = match.voice_id;
  } catch (e) {
    sel.innerHTML = '<option value="">(lỗi tải giọng)</option>';
  }
}
$('#vbEngine').addEventListener('change', () => vbLoadVoices($('#vbEngine').value));
$('#vbLang').addEventListener('change', () => {
  // chọn lại giọng khớp ngôn ngữ nếu có
  const voices = state.vbVoices || [];
  const match = voices.find(v => v.language === $('#vbLang').value);
  if (match) $('#vbVoice').value = match.voice_id;
});
$('#vbRefresh').addEventListener('click', vbInit);

// Dựng payload giọng dùng chung (Bước 2 và Bước 5)
function buildVoicePayload() {
  const existingProfile = $('#vbProfile').value;
  if (existingProfile) {
    const prof = (state.vbProfiles || []).find(p => p.id === existingProfile);
    return { profile_id: existingProfile, engine: prof && prof.engine };
  }
  const voiceId = $('#vbVoice').value;
  if (!voiceId) return null;
  const v = (state.vbVoices || []).find(x => x.voice_id === voiceId);
  return { engine: $('#vbEngine').value, voiceId, voiceName: v && v.name };
}
function voiceLabel() {
  const ep = $('#vbProfile');
  if (ep.value) return 'Profile: ' + (ep.options[ep.selectedIndex] ? ep.options[ep.selectedIndex].text : ep.value);
  const ev = $('#vbVoice');
  return `${$('#vbEngine').value} · ${ev.options[ev.selectedIndex] ? ev.options[ev.selectedIndex].text : ''} · ${$('#vbLang').value}`;
}

$('#vbGenerate').addEventListener('click', async () => {
  const text = $('#scriptBody').value.trim();
  if (!text) { toast('Chưa có kịch bản để đọc', 'err'); return; }
  const payload = buildVoicePayload();
  if (!payload) { toast('Chọn 1 giọng, hoặc chọn profile có sẵn bên dưới', 'err'); return; }

  const btn = $('#vbGenerate'); const old = btn.textContent;
  btn.disabled = true; btn.textContent = '🎙️ Đang tạo…';
  $('#vbProg').textContent = 'Đang tổng hợp giọng (kịch bản dài có thể mất vài phút)…';
  try {
    const r = await window.api.vbGenerate({
      ...payload,
      text,
      language: $('#vbLang').value,
    });
    state.audio = { base64: r.base64, mimeType: r.mimeType };
    const player = $('#vbPlayer');
    player.autoplay = false;
    player.src = `data:${r.mimeType};base64,${r.base64}`;
    player.hidden = false;
    player.load();
    player.pause();
    $('#vbSaveRow').hidden = false;
    const kb = Math.round((r.bytes || 0) / 1024);
    $('#vbInfo').textContent = `${r.duration ? r.duration.toFixed(1) + 's · ' : ''}${kb} KB · ${r.mimeType}`;
    $('#vbProg').textContent = '✓ Xong';
    toast('Đã tạo giọng đọc', 'ok');
  } catch (e) {
    $('#vbProg').textContent = '';
    toast('Lỗi VoiceBox: ' + e.message, 'err');
  } finally {
    btn.disabled = false; btn.textContent = old;
  }
});

$('#vbSave').addEventListener('click', async () => {
  if (!state.audio) return;
  const d = await window.api.chooseFolder();
  if (!d) return;
  const full = `${d}\\${sanitize(state.title || 'bible-flow')}`;
  await window.api.ensureDir(full);
  const path = await window.api.saveAudio({ folder: full, filename: `voiceover_${sanitize(state.title || 'narration')}`, base64: state.audio.base64, mimeType: state.audio.mimeType });
  toast('Đã lưu: ' + path, 'ok');
  window.api.openFolder(full);
});

// ---------- Step 4 → 5 (Ghép video) ----------
$('#goVideo').addEventListener('click', () => {
  if (!state.prompts.length) { toast('Chưa có prompt/ảnh', 'err'); return; }
  markDone(4);
  goStep(5);
  $('#vidVoiceInfo').textContent = 'Giọng: ' + voiceLabel();
  if (state.videoImages && state.videoImages.length) renderPairing();
});

function fileUrl(p) { return 'file:///' + p.replace(/\\/g, '/'); }

$('#chooseImgFolder').addEventListener('click', async () => {
  const d = await window.api.chooseFolder();
  if (!d) return;
  const imgs = await window.api.listImages(d);
  state.videoFolder = d;
  state.videoImagesRaw = imgs;
  // nếu chưa có prompt (mở app mới) → thử nạp _prompts.json từ thư mục
  if (!state.prompts || !state.prompts.length) {
    const pj = await window.api.loadProjectFolder(d);
    if (pj && pj.prompts && pj.prompts.length) {
      state.prompts = pj.prompts;
      if (pj.title) state.title = pj.title;
      saveProject();
      toast(`Đã nạp ${pj.prompts.length} prompt từ thư mục`, 'ok');
    } else {
      toast('Thư mục không có _prompts.json — cần làm Bước 1–3 hoặc chọn thư mục có lưu prompt', 'err');
    }
  }
  $('#imgFolderInfo').textContent = `${imgs.length} ảnh · ${d}`;
  applyImgSort();
});

const STOP = new Set([
  // từ chức năng tiếng Anh
  'the','and','with','for','into','his','her','their','from','that','this','are','was','were','has','had','who','what','when','where','will','you','they','them','our','out','not','but','all','can','one','two','your',
  // từ style/chung xuất hiện ở MỌI ảnh & prompt → gây nhiễu khớp
  'god','bible','illustration','watercolor','scene','image','images','style','background','white','cream','jpeg','picture','png','jpg','webp','flow','imagen','nano','banana',
  'stick','figure','figures','human','humans','people','person','vector','flat','minimal','animation','animated','character','characters','drawing','cartoon','simple','bold','outline','outlines','pastel','modern','explainer','kurzgesagt','line','art','illustrated','painting','watercolour','soft','hand','drawn','ink','composition','horizontal','aspect','ratio','color','colour','palette','show','showing','depicting','depicts','featuring',
]);
function tokenize(s) {
  return new Set(String(s).toLowerCase().replace(/\d+/g, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)));
}
function overlap(a, b) { let n = 0; for (const t of a) if (b.has(t)) n++; return n; }

// Tự động khớp ảnh (tên file Flow mô tả cảnh) với prompt theo nội dung — gán 1-1.
function autoMatchImages() {
  const imgs = state.videoImagesRaw || [];
  const prompts = state.prompts || [];
  const iTokens = imgs.map(im => tokenize(im.name));
  // Khớp theo NỘI DUNG thật (title + narration). Bỏ phần prompt vì nó toàn từ style → gây nhiễu.
  const pTokens = prompts.map(p => tokenize(`${p.title || ''} ${p.title || ''} ${p.narration || p.prompt || ''}`));
  const pairs = [];
  imgs.forEach((im, ii) => prompts.forEach((p, jj) => {
    const sc = overlap(iTokens[ii], pTokens[jj]);
    if (sc > 0) pairs.push([sc, ii, jj]);
  }));
  pairs.sort((a, b) => b[0] - a[0]);
  const result = new Array(prompts.length).fill(null);
  const usedImg = new Set(), usedP = new Set();
  for (const [, ii, jj] of pairs) {
    if (usedImg.has(ii) || usedP.has(jj)) continue;
    result[jj] = imgs[ii]; usedImg.add(ii); usedP.add(jj);
  }
  // ảnh chưa khớp → điền vào các ô trống còn lại
  const leftover = imgs.filter((_, ii) => !usedImg.has(ii));
  let li = 0;
  for (let j = 0; j < result.length; j++) if (!result[j] && li < leftover.length) result[j] = leftover[li++];
  state.videoImages = result;
  const matched = usedP.size;
  $('#imgFolderInfo').textContent = `${imgs.length} ảnh · khớp tự động ${matched}/${prompts.length} · ${state.videoFolder || ''}`;
  renderPairing();
}

function applyImgSort() {
  const key = $('#imgSort').value;
  if (key === 'auto') { autoMatchImages(); return; }
  const arr = (state.videoImagesRaw || []).slice();
  if (key === 'name') arr.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  else arr.sort((a, b) => (a[key] || 0) - (b[key] || 0));
  state.videoImages = arr;
  renderPairing();
}
$('#imgSort').addEventListener('change', applyImgSort);

function moveImage(i, dir) {
  const a = state.videoImages;
  const j = i + dir;
  if (!a || j < 0 || j >= a.length) return;
  [a[i], a[j]] = [a[j], a[i]];
  renderPairing();
}

function renderPairing() {
  const grid = $('#pairGrid');
  const imgs = state.videoImages || [];
  const n = state.prompts.length;
  const warn = $('#pairWarn');
  const missingNarr = state.prompts.some(p => !(p.narration && p.narration.trim()));

  let msgs = [];
  if (imgs.length !== n) msgs.push(`⚠️ Có ${imgs.length} ảnh nhưng ${n} prompt. Tool ghép theo thứ tự tên file; nên đảm bảo số ảnh = số prompt và đặt tên theo thứ tự (001, 002…).`);
  if (missingNarr) msgs.push('⚠️ Một số prompt thiếu "đoạn lời" (narration). Hãy quay lại Bước 3 bấm "Sinh prompt ảnh" lại để tạo narration cho đồng bộ.');
  warn.hidden = msgs.length === 0;
  warn.innerHTML = msgs.join('<br>');

  grid.innerHTML = '';
  state.prompts.forEach((p, i) => {
    const img = imgs[i];
    const cell = document.createElement('div');
    cell.className = 'pair-cell';
    const thumb = img
      ? `<img class="thumb" src="${fileUrl(img.path)}" title="${escapeHtml(img.name)}" />`
      : `<div class="thumb missing">thiếu ảnh</div>`;
    cell.innerHTML = `
      <div class="pair-move">
        <button class="btn tiny mv" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn tiny mv" data-i="${i}" data-d="1" ${i === imgs.length - 1 ? 'disabled' : ''}>↓</button>
      </div>
      ${thumb}
      <div class="pair-info">
        <div class="pair-num">#${i + 1} · Part ${p.part || '-'} · ${escapeHtml(p.title || '')}${img ? ' · ' + escapeHtml(img.name) : ' · (chưa có ảnh)'}</div>
        <div class="pair-narr">${escapeHtml((p.narration || '(thiếu đoạn lời)').slice(0, 240))}</div>
      </div>`;
    grid.appendChild(cell);
  });
  grid.querySelectorAll('.mv').forEach(b => b.addEventListener('click', () => moveImage(parseInt(b.dataset.i, 10), parseInt(b.dataset.d, 10))));
}

// ---------- Thumbnail ----------
$('#genThumbs').addEventListener('click', async () => {
  if (!requireKey()) return;
  const title = (state.title || $('#scriptTitle').value || '').trim();
  const script = (state.script || $('#scriptBody').value || '').trim();
  if (!script) { toast('Cần có kịch bản (Bước 2) trước', 'err'); return; }
  const btn = $('#genThumbs'); const old = btn.textContent;
  btn.disabled = true; btn.textContent = 'Đang tạo…';
  $('#thumbList').textContent = 'Đang sinh prompt thumbnail…';
  try {
    const r = await window.api.generateThumbnails({ title, script });
    renderThumbs(r.thumbnails);
    toast(`Đã tạo ${r.thumbnails.length} mẫu thumbnail`, 'ok');
  } catch (e) {
    $('#thumbList').textContent = '';
    toast('Lỗi tạo thumbnail: ' + e.message, 'err');
  } finally { btn.disabled = false; btn.textContent = old; }
});

function renderThumbs(thumbs) {
  const box = $('#thumbList');
  box.innerHTML = '';
  box.className = 'prompt-list';
  thumbs.forEach((t) => {
    const card = document.createElement('div');
    card.className = 'prompt-card';
    card.innerHTML = `
      <div class="prompt-head">
        <span class="badge">Mẫu ${escapeHtml(t.variation)}</span>
        <span class="badge part">${escapeHtml(t.pattern)}</span>
        <span class="ptitle">${escapeHtml(t.rationale || '')}</span>
      </div>
      ${t.overlay_text ? `<div class="neg"><span>Chữ overlay (Canva):</span> ${escapeHtml(t.overlay_text)} <button class="btn tiny tcopy" data-t="${encodeURIComponent(t.overlay_text)}">Copy chữ</button></div>` : ''}
      <div class="prompt-text">${escapeHtml(t.prompt_with_text || '')}</div>
      <div class="actions inline" style="margin-top:8px">
        <button class="btn tiny tcopy" data-t="${encodeURIComponent(t.prompt_with_text || '')}">📋 Copy bản CÓ chữ</button>
        <button class="btn tiny tcopy" data-t="${encodeURIComponent(t.prompt_without_text || '')}">📋 Copy bản KHÔNG chữ</button>
      </div>`;
    box.appendChild(card);
  });
  box.querySelectorAll('.tcopy').forEach(b => b.addEventListener('click', async () => {
    await window.api.copyText(decodeURIComponent(b.dataset.t));
    toast('Đã copy', 'ok');
  }));
}

// ---------- SEO ----------
$('#genSeo').addEventListener('click', async () => {
  if (!requireKey()) return;
  const title = (state.title || $('#scriptTitle').value || '').trim();
  const script = (state.script || $('#scriptBody').value || '').trim();
  if (!script) { toast('Cần có kịch bản (Bước 2) trước', 'err'); return; }
  const btn = $('#genSeo'); const old = btn.textContent;
  btn.disabled = true; btn.textContent = 'Đang tạo…';
  $('#seoBox').textContent = 'Đang tạo SEO…';
  try {
    const r = await window.api.generateSeo({ title, script });
    renderSeo(r);
    toast('Đã tạo SEO', 'ok');
  } catch (e) {
    $('#seoBox').textContent = '';
    toast('Lỗi tạo SEO: ' + e.message, 'err');
  } finally { btn.disabled = false; btn.textContent = old; }
});

function copyBtn(text, label) {
  return `<button class="btn tiny scopy" data-t="${encodeURIComponent(text)}">${label || '📋 Copy'}</button>`;
}
function renderSeo(r) {
  const box = $('#seoBox');
  box.className = '';
  box.style.fontSize = '';
  const titles = (r.titles || []).map((t, i) =>
    `<div class="seo-row"><span class="seo-idx">${i + 1}</span><span class="seo-title">${escapeHtml(t)}</span>${copyBtn(t)}</div>`).join('');
  box.innerHTML = `
    <div class="seo-block">
      <div class="seo-h">Tiêu đề (chọn 1) <span class="muted">· runtime ~${escapeHtml(r.estimatedRuntime || '')}</span></div>
      ${titles}
    </div>
    <div class="seo-block">
      <div class="seo-h">Mô tả (kèm chapters) ${copyBtn(r.description, '📋 Copy mô tả')}</div>
      <textarea class="seo-area" readonly rows="10">${escapeHtml(r.description)}</textarea>
    </div>
    <div class="seo-block">
      <div class="seo-h">Tags ${copyBtn(r.tagsString, '📋 Copy tags')}</div>
      <div class="prompt-text">${escapeHtml(r.tagsString)}</div>
    </div>
    <div class="seo-block">
      <div class="seo-h">Hashtags ${copyBtn((r.hashtags || []).join(' '))}</div>
      <div class="prompt-text">${escapeHtml((r.hashtags || []).join(' '))}</div>
    </div>
    <div class="seo-block">
      <div class="seo-h">Pinned comment ${copyBtn(r.pinned_comment)}</div>
      <div class="prompt-text">${escapeHtml(r.pinned_comment)}</div>
    </div>`;
  box.querySelectorAll('.scopy').forEach(b => b.addEventListener('click', async () => {
    await window.api.copyText(decodeURIComponent(b.dataset.t));
    toast('Đã copy', 'ok');
  }));
}

let vidUnsub = null;
$('#makeVideo').addEventListener('click', async () => {
  const imgs = state.videoImages || [];
  const n = state.prompts.length;
  if (!imgs.length) { toast('Chọn thư mục ảnh trước', 'err'); return; }
  const count = Math.min(imgs.length, n);
  const voice = buildVoicePayload();
  if (!voice) { toast('Chọn giọng ở Bước 2 trước (engine + giọng)', 'err'); goStep(2); return; }
  if (state.prompts.slice(0, count).some(p => !(p.narration && p.narration.trim()))) {
    toast('Thiếu đoạn lời (narration) — sinh lại prompt ở Bước 3', 'err'); return;
  }

  const outFolder = `${state.videoFolder}\\_video`;
  const workDir = `${outFolder}\\work`;
  await window.api.ensureDir(workDir);
  const outPath = `${outFolder}\\${sanitize(state.title || 'video')}.mp4`;

  const btn = $('#makeVideo'); btn.disabled = true;
  $('#vidPlayer').hidden = true; $('#vidOpen').hidden = true;
  const setBar = (pct) => { $('#vidFill').style.width = pct + '%'; $('#vidPct').textContent = pct + '%'; };
  setBar(0);

  try {
    // 1) TTS từng đoạn
    const items = [];
    const lang = $('#vbLang').value;
    let curSeg = 0;
    const vbUnsub = window.api.onVbProgress((d) => {
      $('#vidStage').textContent = `Đọc giọng đoạn ${curSeg}/${count}… (${d.seconds}s)`;
    });
    try {
      for (let i = 0; i < count; i++) {
        curSeg = i + 1;
        $('#vidStage').textContent = `Đọc giọng đoạn ${curSeg}/${count}…`;
        const r = await window.api.vbGenerate({ ...voice, text: state.prompts[i].narration, language: lang });
        const audioPath = await window.api.saveAudio({ folder: workDir, filename: `seg_${String(i + 1).padStart(4, '0')}`, base64: r.base64, mimeType: r.mimeType });
        items.push({ image: imgs[i].path, audio: audioPath, duration: r.duration || null, text: state.prompts[i].narration });
        setBar(Math.round(((i + 1) / count) * 40));
      }
    } finally { vbUnsub && vbUnsub(); }

    // 2) Ghép video
    $('#vidStage').textContent = 'Đang ghép video…';
    if (vidUnsub) vidUnsub();
    vidUnsub = window.api.onVideoProgress((p) => {
      // map 0..100 của assemble vào 40..100
      setBar(40 + Math.round(p.pct * 0.6));
      if (p.stage) $('#vidStage').textContent = ({ normalize: 'Chuẩn hoá ảnh…', audio: 'Nối âm thanh…', render: 'Render video…', done: '✓ Hoàn tất' })[p.stage] || $('#vidStage').textContent;
    });
    const res = await window.api.assembleVideo({ items, outPath, workDir, burnSubtitles: $('#burnSub').checked });
    if (vidUnsub) { vidUnsub(); vidUnsub = null; }

    setBar(100);
    $('#vidStage').textContent = `✓ Xong (${res.total ? res.total.toFixed(1) + 's' : ''}) · phụ đề: ${res.srtPath ? '.srt đã lưu' : 'không'}`;
    $('#vidOut').textContent = res.outPath;
    $('#vidOpen').hidden = false;
    const pl = $('#vidPlayer'); pl.autoplay = false; pl.src = fileUrl(res.outPath); pl.hidden = false; pl.load(); pl.pause();
    markDone(5);
    toast('Đã tạo video!', 'ok');
    window.api.openFolder(outFolder);
  } catch (e) {
    if (vidUnsub) { vidUnsub(); vidUnsub = null; }
    $('#vidStage').textContent = '';
    toast('Lỗi ghép video: ' + e.message, 'err');
  } finally {
    btn.disabled = false;
  }
});
$('#vidOpen').addEventListener('click', () => { if (state.videoFolder) window.api.openFolder(`${state.videoFolder}\\_video`); });

// ---------- GPU / CUDA ----------
let cudaTimer = null;

async function cudaRefresh() {
  const st = $('#cudaStatus');
  try {
    const s = await window.api.vbCudaStatus();
    const enableBtn = $('#cudaEnable');
    if (s.active) { st.textContent = '● GPU đang bật (CUDA active)'; st.className = 'vb-status ok'; enableBtn.disabled = true; enableBtn.textContent = 'GPU đã bật'; }
    else if (s.downloading) { st.textContent = '● Đang tải CUDA…'; st.className = 'vb-status'; enableBtn.disabled = true; pollCuda(); }
    else if (s.available) { st.textContent = '● CUDA đã tải — khởi động lại VoiceBox để kích hoạt'; st.className = 'vb-status'; enableBtn.disabled = false; enableBtn.textContent = 'Tải & bật GPU'; }
    else { st.textContent = '● Đang chạy CPU (chưa cài CUDA)'; st.className = 'vb-status err'; enableBtn.disabled = false; enableBtn.textContent = 'Tải & bật GPU'; }
  } catch {
    st.textContent = '● Không kết nối được VoiceBox';
    st.className = 'vb-status err';
  }
}

function pollCuda() {
  clearInterval(cudaTimer);
  $('#cudaProgWrap').hidden = false;
  cudaTimer = setInterval(async () => {
    try {
      const p = await window.api.vbCudaProgress();
      if (p) {
        let pct = (p.progress != null) ? (p.progress <= 1 ? p.progress * 100 : p.progress) : null;
        if (pct != null) { $('#cudaFill').style.width = pct.toFixed(0) + '%'; $('#cudaProgText').textContent = pct.toFixed(0) + '%'; }
        $('#cudaNote').textContent = p.filename ? ('Đang tải: ' + p.filename) : (p.status || '');
        if (p.error) { clearInterval(cudaTimer); $('#cudaNote').textContent = 'Lỗi: ' + p.error; return; }
      }
      const s = await window.api.vbCudaStatus();
      if (!s.downloading && (s.available || s.active)) {
        clearInterval(cudaTimer);
        $('#cudaProgWrap').hidden = true;
        $('#cudaNote').textContent = '✓ Đã tải CUDA. Nếu chưa active, khởi động lại VoiceBox.';
        cudaRefresh();
        toast('Đã tải CUDA xong', 'ok');
      }
    } catch { /* tiếp tục */ }
  }, 2000);
}

$('#cudaEnable').addEventListener('click', async () => {
  $('#cudaNote').textContent = 'Bắt đầu tải CUDA (~2.4 GB)…';
  try { await window.api.vbCudaDownload(); pollCuda(); }
  catch (e) {
    if (/already downloaded|already/i.test(e.message)) {
      $('#cudaNote').textContent = '✓ CUDA đã tải sẵn.';
      cudaRefresh();
    } else {
      toast('Lỗi bật GPU: ' + e.message, 'err'); $('#cudaNote').textContent = '';
    }
  }
});
$('#cudaDisable').addEventListener('click', async () => {
  try { await window.api.vbCudaDisable(); toast('Đã tắt GPU (CUDA)', 'ok'); cudaRefresh(); }
  catch (e) { toast('Lỗi: ' + e.message, 'err'); }
});

// ---------- Tự động hoá Google Flow (Playwright) ----------
function autoLog(msg, cls = '') {
  const box = $('#autoLog');
  if (!box) return;
  const line = document.createElement('div');
  line.className = 'log-line ' + cls;
  line.textContent = msg;
  box.appendChild(line);
  box.scrollTop = box.scrollHeight;
}
function setFlowConn(text, cls = '') {
  const el = $('#flowConn');
  if (el) { el.textContent = text; el.className = 'vb-status ' + cls; }
}

$('#flowLaunch')?.addEventListener('click', async () => {
  setFlowConn('● Đang mở Chrome…');
  try {
    await window.api.flowLaunch({ target: $('#flowTarget')?.value || 'flow' });
    autoLog('Đã mở Chrome. Nếu chưa đăng nhập, hãy đăng nhập Google/Gemini Pro trong cửa sổ Chrome vừa mở, rồi bấm "Kiểm tra sẵn sàng".');
    await refreshFlowStatus();
  } catch (e) { setFlowConn('● Lỗi mở Chrome', 'err'); autoLog('Lỗi: ' + e.message, 'err'); }
});
async function refreshFlowStatus() {
  try {
    const st = await window.api.flowStatus();
    if (!st.open) setFlowConn('● Chưa mở Chrome');
    else if (st.ready) setFlowConn('● Sẵn sàng (đã thấy ô prompt)', 'ok');
    else setFlowConn('● Đã mở — chưa thấy ô prompt (đăng nhập / mở Flow?)', 'err');
  } catch {}
}
$('#flowCheck')?.addEventListener('click', refreshFlowStatus);

$('#flowProbe')?.addEventListener('click', async () => {
  autoLog('Đang dò DOM…');
  try {
    const r = await window.api.flowProbe();
    if (r.error) { autoLog('Probe: ' + r.error, 'err'); return; }
    autoLog('URL: ' + r.url);
    autoLog(`textarea: ${r.textareas.length} | contenteditable: ${r.editables.length} | file input: ${r.fileInputs.length} | button: ${r.buttons.length}`);
    r.textareas.forEach((t, i) => autoLog(`  textarea#${i} placeholder="${t.placeholder}" aria="${t.aria}" visible=${t.visible}`));
    r.editables.forEach((t, i) => autoLog(`  editable#${i} aria="${t.aria}" visible=${t.visible} text="${t.text}"`));
    r.buttons.slice(0, 24).forEach((b, i) => autoLog(`  button#${i} aria="${b.aria}" text="${(b.text || '').replace(/\n/g, ' ')}"`));
    autoLog('→ Gửi các dòng trên cho Claude để chỉnh selector nếu auto chưa chạy đúng.');
  } catch (e) { autoLog('Lỗi probe: ' + e.message, 'err'); }
});

$('#flowPickDir')?.addEventListener('click', async () => {
  const d = await window.api.chooseFolder();
  if (!d) return;
  const full = `${d}\\${sanitize(state.title || 'flow-images')}`;
  await window.api.ensureDir(full);
  state.autoDir = full;
  $('#autoDir').textContent = '📁 Lưu vào: ' + full;
});

let flowUnsub = null;
// Nút 1-chạm: tự mở Chrome + chạy batch đa luồng
$('#flowAutoRun')?.addEventListener('click', async () => {
  if (!state.prompts || !state.prompts.length) { toast('Chưa có prompt (làm Bước 3 trước)', 'err'); return; }
  if (!state.autoDir) { await $('#flowPickDir').click(); if (!state.autoDir) return; }

  // lưu prompt + kịch bản vào thư mục để Bước 5 nạp lại được sau khi mở lại app
  try {
    await window.api.saveText({ folder: state.autoDir, filename: '_prompts.json', content: JSON.stringify(state.prompts, null, 2) });
    await window.api.saveText({ folder: state.autoDir, filename: '_script.txt', content: `${state.title}\n\n${state.script}` });
  } catch {}

  // tự sinh SEO YouTube + xuất nội dung video ra .txt (gói upload sẵn)
  if ($('#autoSeo')?.checked && state.title && state.script) {
    try {
      autoLog('Sinh SEO YouTube + xuất nội dung…');
      const s = await window.api.generateSeo({ title: state.title, script: state.script });
      await window.api.saveText({ folder: state.autoDir, filename: '_seo.txt', content: formatSeo(s) });
      await window.api.saveText({ folder: state.autoDir, filename: '_youtube_upload.txt', content: formatUpload(state.title, state.script, s) });
      autoLog('  ✓ Đã lưu _seo.txt + _youtube_upload.txt', 'ok');
    } catch (e) { autoLog('  SEO lỗi: ' + e.message, 'err'); }
  }

  $('#flowAutoRun').disabled = true; $('#flowStopBtn').disabled = false;

  // sinh prompt thumbnail (tạo ở CUỐI mẻ) nếu bật
  let runPrompts = state.prompts, thumbCount = 0;
  if ($('#autoThumb')?.checked && state.title && state.script) {
    autoLog('Sinh prompt thumbnail (sẽ tạo ở cuối)…');
    try {
      const tw = await appendThumbnails(state.prompts, state.title, state.script);
      runPrompts = tw.all; thumbCount = tw.thumbCount;
      if (tw.data) await window.api.saveText({ folder: state.autoDir, filename: '_thumbnail.txt', content: formatThumbs(tw.data) });
    } catch (e) { autoLog('  thumbnail lỗi: ' + e.message, 'err'); }
  }

  const total = runPrompts.length;
  let completed = 0;
  $('#autoProgText').textContent = `0 / ${total}`;
  $('#autoProgFill').style.width = '0%';
  const conc = parseInt($('#flowConcurrency').value, 10) || 1;
  autoLog(`🚀 Tự động tạo ${total} ảnh (${thumbCount} thumbnail) — ${conc} luồng…`);

  if (flowUnsub) flowUnsub();
  flowUnsub = window.api.onFlowProgress((m) => {
    if (m.type === 'launching') { setFlowConn('● Đang mở Chrome…'); autoLog('Mở Chrome (giữ đăng nhập)…'); }
    else if (m.type === 'prepared') autoLog(`Chuẩn bị: dự án mới=${m.newProject ? '✓' : '–'}, tắt Tác nhân=${m.agentOff ? '✓' : '–'}, đặt 1x=${m.oneX ? '✓' : '–'}`, 'ok');
    else if (m.type === 'start') autoLog(`#${m.index + 1}: đang tạo…`);
    else if (m.type === 'retry') autoLog(`#${m.index + 1}: lỗi (${m.error}) — thử lại lần ${m.attempt + 1}…`, 'err');
    else if (m.type === 'done') {
      completed++;
      autoLog(`#${m.index + 1}: ✓ ${m.path ? m.path.split('\\').pop() : 'xong'}`, 'ok');
      $('#autoProgText').textContent = `${completed} / ${total}`;
      $('#autoProgFill').style.width = `${(completed / total) * 100}%`;
    } else if (m.type === 'error') {
      if (m.index >= 0) { completed++; $('#autoProgText').textContent = `${completed} / ${total}`; }
      autoLog(`${m.index >= 0 ? '#' + (m.index + 1) : '!'}: ✗ ${m.error}`, 'err');
    } else if (m.type === 'submitted') {
      completed++;
      autoLog(`#${m.index + 1}: ✓ đã gửi prompt`, 'ok');
      $('#autoProgText').textContent = `${completed} / ${total} đã gửi`;
      $('#autoProgFill').style.width = `${(completed / total) * 100}%`;
    } else if (m.type === 'waiting-all') autoLog(`Đã gửi hết ${m.submitted} prompt — chờ Flow tạo xong tất cả ảnh…`, 'ok');
    else if (m.type === 'gen-count') $('#autoProgText').textContent = `Đang tạo: ${m.count} ảnh…`;
    else if (m.type === 'zip-start') autoLog('Đang tải cả dự án (.zip) + giải nén…');
    else if (m.type === 'zip-done') autoLog(`Tab ${m.tab}: ✓ tải zip${m.extracted ? ' + giải nén' + (m.removed ? `, bỏ ${m.removed} trùng` : '') + (m.thumbs ? `, tách ${m.thumbs} thumbnail → _thumbnail/` : '') : ' (giải nén lỗi: ' + (m.error || '') + ')'}`, m.extracted ? 'ok' : 'err');
    else if (m.type === 'zip-error') autoLog(`Tab ${m.tab}: ✗ tải dự án lỗi: ${m.error}`, 'err');
    else if (m.type === 'finished') { autoLog(`Hoàn tất: ${m.ok} ảnh OK, ${m.failed} lỗi.`, 'ok'); endFlowRun(); }
    else if (m.type === 'stopped') { autoLog(`Đã dừng (${m.ok} ảnh OK).`, 'err'); endFlowRun(); }
  });

  try {
    await window.api.flowAutoRun({
      prompts: runPrompts,
      thumbCount,
      outputDir: state.autoDir,
      consistency: $('#autoConsistency').checked,
      retry: $('#autoRetry')?.checked !== false,
      downloadMode: $('#autoDownloadMode')?.value || 'zip',
      concurrency: conc,
      target: $('#flowTarget')?.value || 'flow',
      windowMode: $('#flowWindow')?.value || 'normal',
    });
  } catch (e) { autoLog('Lỗi: ' + e.message, 'err'); endFlowRun(); }
});
function endFlowRun() {
  $('#flowAutoRun').disabled = false; $('#flowStopBtn').disabled = true;
  if (state.autoDir) window.api.openFolder(state.autoDir);
}
$('#flowStopBtn')?.addEventListener('click', async () => { await window.api.flowStop(); autoLog('Đang dừng sau ảnh hiện tại…'); });

// ---------- Random chủ đề từ từ khoá ----------
$('#randomTopic')?.addEventListener('click', async () => {
  if (!requireKey()) return;
  const btn = $('#randomTopic'); const old = btn.textContent;
  btn.disabled = true; btn.textContent = '🎲 Đang random…';
  try {
    const t = await window.api.randomTopic({ keyword: $('#topic').value.trim(), niche: $('#niche')?.value });
    if (t) { $('#topic').value = t; toast('Đã random chủ đề', 'ok'); }
  } catch (e) { toast('Lỗi random chủ đề: ' + e.message, 'err'); }
  finally { btn.disabled = false; btn.textContent = old; }
});

// ---------- Random giọng theo ngữ cảnh ----------
$('#vbRandom')?.addEventListener('click', async () => {
  if (!requireKey()) return;
  const engine = $('#vbEngine').value;
  if (!engine) { toast('Chọn engine trước', 'err'); return; }
  const btn = $('#vbRandom'); const old = btn.textContent;
  btn.disabled = true; btn.textContent = '🎲…';
  try {
    if (!state.vbVoices || !state.vbVoices.length) await vbLoadVoices(engine);
    const v = await window.api.randomVoice({ engine, topic: $('#scriptTitle').value || $('#topic').value, tone: $('#tone')?.value });
    if (v && v.voice_id) {
      $('#vbVoice').value = v.voice_id;
      toast(`Giọng: ${v.name}${v.prefer ? ' · ' + v.prefer : ''}`, 'ok');
    } else toast('Không có giọng để random (kiểm tra VoiceBox)', 'err');
  } catch (e) { toast('Lỗi random giọng: ' + e.message, 'err'); }
  finally { btn.disabled = false; btn.textContent = old; }
});

// ---------- Niche dropdown ----------
async function loadNiches() {
  try {
    const niches = await window.api.listNiches();
    const sel = $('#niche');
    if (sel && niches && niches.length) {
      sel.innerHTML = niches.map(n => `<option value="${n.id}">${escapeHtml(n.label)}</option>`).join('');
    }
  } catch {}
}

// ---------- Thông báo khi đang chờ giới hạn API ----------
window.api.onGeminiWait((info) => {
  const sec = Math.ceil((info.waitMs || 0) / 1000);
  if (info.status === 429) toast(`API bị giới hạn 20 lượt/phút — đang tự chờ ~${sec}s rồi chạy tiếp…`, 'err');
  else toast(`Mạng/AI chậm — thử lại sau ~${sec}s…`);
});

// ---------- ALL-IN-ONE (A→Z) ----------
function aioLog(msg, cls = '') {
  const box = $('#aioLog'); if (!box) return;
  const line = document.createElement('div');
  line.className = 'log-line ' + cls; line.textContent = msg;
  box.appendChild(line); box.scrollTop = box.scrollHeight;
}
function formatThumbs(t) {
  return (t.thumbnails || []).map(x =>
    `═══ ${x.variation} · ${x.pattern} ═══\nOverlay text: ${x.overlay_text || ''}\n\n[CÓ CHỮ]\n${x.prompt_with_text || ''}\n\n[KHÔNG CHỮ]\n${x.prompt_without_text || ''}\n`
  ).join('\n');
}
// Sinh prompt thumbnail (3 mẫu) và nối vào CUỐI danh sách prompt → tạo ở Flow rồi tách ra
async function appendThumbnails(prompts, title, script, n = 3) {
  try {
    const t = await window.api.generateThumbnails({ title, script });
    const thumbs = (t.thumbnails || []).slice(0, n).map((x, i) => ({
      index: prompts.length + i + 1, part: 0,
      title: `THUMBNAIL_${x.variation || (i + 1)}`,
      prompt: (x.prompt_with_text || x.prompt_without_text || ''),
      negative_prompt: '', narration: '', isThumb: true,
    })).filter(x => x.prompt);
    return { all: prompts.concat(thumbs), thumbCount: thumbs.length, data: t };
  } catch (e) { return { all: prompts, thumbCount: 0 }; }
}
// Gói nội dung sẵn để copy-paste khi upload YouTube (title + mô tả + tags + script)
function formatUpload(title, script, seo) {
  let out = `════════ NỘI DUNG VIDEO — SẴN ĐỂ UPLOAD ════════\n\nTIÊU ĐỀ:\n${title}\n`;
  if (seo) {
    if (seo.titles && seo.titles.length) out += `\nGỢI Ý TIÊU ĐỀ KHÁC:\n` + seo.titles.map((t, i) => `  ${i + 1}. ${t}`).join('\n') + '\n';
    out += `\nMÔ TẢ (kèm chapters):\n${seo.description || ''}\n`;
    out += `\nTAGS:\n${seo.tagsString || (seo.tags || []).join(', ')}\n`;
    out += `\nHASHTAGS:\n${(seo.hashtags || []).join(' ')}\n`;
    out += `\nPINNED COMMENT:\n${seo.pinned_comment || ''}\n`;
  }
  out += `\n════════ KỊCH BẢN (SCRIPT) ════════\n\n${script || ''}\n`;
  return out;
}
function formatSeo(s) {
  let out = 'TITLES:\n' + (s.titles || []).map((x, i) => `${i + 1}. ${x}`).join('\n');
  out += '\n\nDESCRIPTION:\n' + (s.description || '');
  out += '\n\nTAGS:\n' + (s.tagsString || (s.tags || []).join(', '));
  out += '\n\nHASHTAGS:\n' + ((s.hashtags || []).join(' '));
  out += '\n\nPINNED COMMENT:\n' + (s.pinned_comment || '');
  return out;
}

// Ghép video cho 1 thư mục (khớp ảnh + TTS + assemble) — dùng trong all-in-one
async function aioAssembleVideo(folder, prompts, title) {
  const voice = buildVoicePayload();
  if (!voice) throw new Error('Chưa chọn giọng ở Bước 2');
  const lang = $('#vbLang').value;
  const imgs = await window.api.listImages(folder);
  if (!imgs.length) throw new Error('Thư mục chưa có ảnh');
  state.prompts = prompts; state.videoFolder = folder; state.videoImagesRaw = imgs;
  autoMatchImages();
  const matched = (state.videoImages || []).slice();
  const count = Math.min(matched.length, prompts.length);

  const outFolder = `${folder}\\_video`;
  const workDir = `${outFolder}\\work`;
  await window.api.ensureDir(workDir);
  const outPath = `${outFolder}\\${sanitize(title)}.mp4`;

  const items = [];
  for (let i = 0; i < count; i++) {
    if (aioStopFlag) throw new Error('Đã dừng');
    const narr = prompts[i].narration;
    if (!matched[i] || !narr || !narr.trim()) continue;
    const r = await window.api.vbGenerate({ ...voice, text: narr, language: lang });
    const audioPath = await window.api.saveAudio({ folder: workDir, filename: `seg_${String(i + 1).padStart(4, '0')}`, base64: r.base64, mimeType: r.mimeType });
    items.push({ image: matched[i].path, audio: audioPath, duration: r.duration || null, text: narr });
  }
  if (!items.length) throw new Error('Không có đoạn nào để ghép (thiếu ảnh/narration)');
  await window.api.assembleVideo({ items, outPath, workDir, burnSubtitles: $('#burnSub')?.checked });
  return outPath;
}

let aioStopFlag = false;
$('#aioPickDir')?.addEventListener('click', async () => {
  const d = await window.api.chooseFolder(); if (!d) return;
  state.aioDir = d; $('#aioDir').textContent = '📁 Gốc: ' + d;
});
$('#aioStop')?.addEventListener('click', () => { aioStopFlag = true; window.api.flowStop(); aioLog('Đang dừng sau bước hiện tại…', 'err'); });
$('#aioRun')?.addEventListener('click', runAllInOne);

async function runAllInOne() {
  if (!requireKey()) return;
  if (!state.aioDir) { await $('#aioPickDir').click(); if (!state.aioDir) return; }
  const optImages = $('#aioImages').checked, optVideo = $('#aioVideo').checked, optThumb = $('#aioThumb').checked, optSeo = $('#aioSeo').checked;
  if (optVideo && !buildVoicePayload()) { toast('Chọn giọng ở Bước 2 trước (cho ghép video)', 'err'); goStep(2); return; }

  let topics = $('#aioTopics').value.split('\n').map(s => s.trim()).filter(Boolean);
  let N = topics.length || (parseInt($('#aioCount').value, 10) || 1);
  const keyword = $('#topic').value.trim();
  if (!topics.length) {
    aioLog(`Random ${N} chủ đề từ từ khoá "${keyword || '(trống)'}"…`);
    for (let i = 0; i < N; i++) {
      if (aioStopFlag) break;
      try { const t = await window.api.randomTopic({ keyword, niche: $('#niche')?.value }); topics.push(t || `${keyword} ${i + 1}`); }
      catch { topics.push(keyword ? `${keyword} ${i + 1}` : `Video ${i + 1}`); }
    }
  }
  N = topics.length;

  aioStopFlag = false;
  $('#aioRun').disabled = true; $('#aioStop').disabled = false;
  $('#aioText').textContent = `0 / ${N}`; $('#aioFill').style.width = '0%';
  if (optImages) aioLog('Lưu ý: lần đầu sẽ mở Chrome — hãy đảm bảo đã đăng nhập Gemini Pro.');

  const unsub = window.api.onFlowProgress((m) => {
    if (m.type === 'submitted') aioLog(`   ảnh #${m.index + 1} đã gửi`);
    else if (m.type === 'zip-done') aioLog(`   ✓ tải ảnh${m.removed ? ` (bỏ ${m.removed} trùng)` : ''}`, 'ok');
    else if (m.type === 'prepared') aioLog(`   chuẩn bị Flow (1x=${m.oneX ? '✓' : '–'})`);
    else if (m.type === 'error' && m.index >= 0) aioLog(`   ảnh #${m.index + 1} lỗi`, 'err');
  });

  let okV = 0; const failedVids = [];
  try {
    for (let v = 0; v < N; v++) {
      if (aioStopFlag) break;
      const topic = topics[v];
      aioLog(`━━━ VIDEO ${v + 1}/${N}: "${topic}" ━━━`, 'ok');
      try {
      aioLog('• Tạo kịch bản…');
      const sr = await window.api.generateScript({ topic, length: $('#length').value, tone: $('#tone').value, niche: $('#niche')?.value });
      const title = sr.title || topic, script = sr.script;
      state.title = title; state.script = script;

      aioLog('• Sinh prompt ảnh…');
      const pr = await window.api.generatePrompts({ script, total: parseInt($('#total').value, 10) || 30, mode: $('#mode').value, sceneType: $('#sceneType').value, textLabels: $('#textLabels').value, niche: $('#niche')?.value });
      const prompts = pr.images; state.prompts = prompts;
      if ($('#scriptTitle')) $('#scriptTitle').value = title;
      if ($('#scriptBody')) $('#scriptBody').value = script;
      renderPrompts(); saveProject();

      const folder = `${state.aioDir}\\${String(v + 1).padStart(2, '0')}_${sanitize(title)}`;
      await window.api.ensureDir(folder);
      await window.api.saveText({ folder, filename: '_script.txt', content: `${title}\n\n${script}` });
      await window.api.saveText({ folder, filename: '_prompts.json', content: JSON.stringify(prompts, null, 2) });

      // Thumbnail: sinh prompt (xuất .txt) + nối vào cuối mẻ ảnh để tạo luôn trên Flow
      let runPrompts = prompts, thumbCount = 0;
      if (optThumb && !aioStopFlag) {
        try {
          aioLog('• Thumbnail (prompt + tạo ảnh ở cuối)…');
          const tw = await appendThumbnails(prompts, title, script);
          runPrompts = tw.all; thumbCount = tw.thumbCount;
          if (tw.data) await window.api.saveText({ folder, filename: '_thumbnail.txt', content: formatThumbs(tw.data) });
        } catch (e) { aioLog('  thumbnail lỗi: ' + e.message, 'err'); }
      }
      if (optSeo && !aioStopFlag) {
        try {
          aioLog('• Xuất SEO + nội dung…');
          const s = await window.api.generateSeo({ title, script });
          await window.api.saveText({ folder, filename: '_seo.txt', content: formatSeo(s) });
          await window.api.saveText({ folder, filename: '_youtube_upload.txt', content: formatUpload(title, script, s) });
        } catch (e) { aioLog('  seo lỗi: ' + e.message, 'err'); }
      }
      if (optImages && !aioStopFlag) {
        aioLog('• Tạo ảnh trên Flow…');
        await window.api.flowAutoRun({ prompts: runPrompts, thumbCount, outputDir: folder, consistency: false, downloadMode: 'zip', concurrency: parseInt($('#flowConcurrency')?.value, 10) || 1, retry: true, target: $('#flowTarget')?.value || 'flow', windowMode: $('#flowWindow')?.value || 'normal' });
      }
      if (optVideo && !aioStopFlag) {
        try { aioLog('• Ghép video…'); const out = await aioAssembleVideo(folder, prompts, title); aioLog('  ✓ video: ' + out.split('\\').pop(), 'ok'); }
        catch (e) { aioLog('  video lỗi: ' + e.message, 'err'); }
      }

      okV++;
      $('#aioText').textContent = `${v + 1} / ${N}`; $('#aioFill').style.width = `${((v + 1) / N) * 100}%`;
      aioLog(`✓ Xong video ${v + 1} → ${folder}`, 'ok');
      } catch (e) {
        failedVids.push(v + 1);
        aioLog(`✗ Video ${v + 1} lỗi: ${e.message} — bỏ qua, sang video sau.`, 'err');
        if (/quota|429|rate|exceeded/i.test(e.message || '')) { aioLog('Quota cạn — nghỉ 60s cho quota hồi rồi tiếp…'); await new Promise(r => setTimeout(r, 60000)); }
      }
    }
    aioLog(`🎉 HOÀN TẤT ${okV}/${N} video.${failedVids.length ? ' Lỗi ở video: ' + failedVids.join(', ') : ''}`, failedVids.length ? 'err' : 'ok');
    if (state.aioDir) window.api.openFolder(state.aioDir);
  } catch (e) { aioLog('Lỗi: ' + e.message, 'err'); }
  finally { unsub && unsub(); $('#aioRun').disabled = false; $('#aioStop').disabled = true; }
}

// ---------- Lưu / khôi phục dự án ----------
function saveProject() {
  try { window.api.saveProject({ title: state.title, script: state.script, prompts: state.prompts, niche: $('#niche')?.value, savedAt: Date.now() }); } catch {}
}
async function restoreProject() {
  try {
    const p = await window.api.loadProject();
    if (p && Array.isArray(p.prompts) && p.prompts.length) {
      state.title = p.title || ''; state.script = p.script || ''; state.prompts = p.prompts;
      if ($('#scriptTitle')) $('#scriptTitle').value = state.title;
      if ($('#scriptBody')) $('#scriptBody').value = state.script;
      renderPrompts();
      markDone(1); markDone(2); markDone(3);
      toast(`Đã khôi phục dự án trước: ${state.prompts.length} prompt`, 'ok');
    }
  } catch {}
}

// ---------- init ----------
loadNiches();
loadSettings();
restoreProject();
