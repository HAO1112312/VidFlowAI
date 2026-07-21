// Client cho VoiceBox local API (FastAPI). Chạy trong main process.
const DEFAULT_URL = 'http://127.0.0.1:17493';

function base(url) { return (url || DEFAULT_URL).replace(/\/+$/, ''); }

async function req(url, path, opts = {}) {
  const res = await fetch(base(url) + path, opts);
  const ct = res.headers.get('content-type') || '';
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      if (ct.includes('json')) { const j = await res.json(); msg = (j.detail && (j.detail.msg || JSON.stringify(j.detail))) || j.message || msg; }
      else msg = (await res.text()) || msg;
    } catch {}
    const e = new Error(msg); e.status = res.status; throw e;
  }
  if (ct.includes('json')) return res.json();
  return res;
}

async function health(url) {
  return req(url, '/health');
}

async function listProfilesRaw(url) {
  const data = await req(url, '/profiles');
  return Array.isArray(data) ? data : (data.items || data.profiles || []);
}

async function listProfiles(url) {
  return (await listProfilesRaw(url)).map(p => ({
    id: p.id,
    name: p.name || p.id,
    language: p.language || 'en',
    engine: p.default_engine || p.preset_engine || 'qwen',
    voice_type: p.voice_type || null,
    preset_engine: p.preset_engine || null,
    preset_voice_id: p.preset_voice_id || null,
    description: p.description || '',
  }));
}

// Danh sách giọng preset của 1 engine
async function listPresetVoices(url, engine) {
  const data = await req(url, `/profiles/presets/${encodeURIComponent(engine)}`);
  const voices = (data && data.voices) || [];
  return voices.map(v => ({ voice_id: v.voice_id, name: v.name || v.voice_id, gender: v.gender || '', language: v.language || 'en' }));
}

// Tìm hoặc tạo profile preset cho engine+voice -> trả về profile_id
async function ensurePresetProfile(url, { engine, voiceId, voiceName, language = 'en' }) {
  const all = await listProfilesRaw(url);
  const found = all.find(p => (p.preset_engine === engine) && (p.preset_voice_id === voiceId));
  if (found) return found.id;
  const body = {
    name: `${voiceName || voiceId} (${engine})`.slice(0, 100),
    description: 'Auto-created by Bible Image Flow',
    language,
    voice_type: 'preset',
    preset_engine: engine,
    preset_voice_id: voiceId,
    default_engine: engine,
  };
  const created = await req(url, '/profiles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return created.id;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// Tạo giọng đọc. Trả về { id, status, duration }. onPoll(tries, status) để báo tiến độ.
async function generate(url, { profile_id, text, language = 'en', engine, instruct }, onPoll = null) {
  const body = { profile_id, text, language };
  if (engine) body.engine = engine;
  if (instruct) body.instruct = instruct;

  let gen = await req(url, '/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  let status = (gen.status || 'completed').toLowerCase();
  const id = gen.id;
  // Poll qua /history/{id} (JSON thuần). Tối đa ~5 phút/đoạn — quá thì coi như kẹt, báo lỗi.
  const MAX_TRIES = 150;
  let tries = 0;
  while (!['completed', 'failed', 'error', 'cancelled'].includes(status) && tries < MAX_TRIES) {
    await sleep(2000);
    tries++;
    if (onPoll) try { onPoll(tries, status); } catch {}
    try {
      const st = await req(url, `/history/${id}`);
      status = (st.status || st.state || 'processing').toLowerCase();
      if (st.duration) gen.duration = st.duration;
      if (st.error) gen.error = st.error;
    } catch { /* tiếp tục thử */ }
  }
  if (status !== 'completed') {
    const stuck = tries >= MAX_TRIES;
    throw new Error('VoiceBox đọc giọng ' + (stuck ? 'bị kẹt >5 phút (thử bật GPU / khởi động lại VoiceBox / rút ngắn đoạn)' : 'thất bại') + (gen.error ? `: ${gen.error}` : ` (status: ${status})`));
  }
  return { id, status, duration: gen.duration || null };
}

// Lấy file audio -> base64 + mime
async function fetchAudio(url, id) {
  const res = await req(url, `/audio/${id}`);
  const mimeType = res.headers.get('content-type') || 'audio/wav';
  const buf = Buffer.from(await res.arrayBuffer());
  return { mimeType, base64: buf.toString('base64'), bytes: buf.length };
}

// ---- GPU / CUDA backend ----
async function cudaStatus(url) {
  return req(url, '/backend/cuda-status');
}
async function cudaDownload(url) {
  return req(url, '/backend/download-cuda', { method: 'POST' });
}
async function cudaProgress(url) {
  return req(url, '/backend/cuda-progress');
}
async function cudaDisable(url) {
  return req(url, '/backend/cuda', { method: 'DELETE' });
}

module.exports = {
  health, listProfiles, listPresetVoices, ensurePresetProfile, generate, fetchAudio,
  cudaStatus, cudaDownload, cudaProgress, cudaDisable, DEFAULT_URL,
};
