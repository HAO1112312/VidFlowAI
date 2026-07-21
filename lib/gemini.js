// Gemini REST wrapper (chạy trong main process của Electron, dùng global fetch của Node).
const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';

function endpoint(model, apiKey) {
  return `${API_ROOT}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function isTransient(status, msg) {
  if (status === 503 || status === 429 || status === 500) return true;
  return /overloaded|high demand|unavailable|try again later|rate limit|timeout|deadline/i.test(msg || '');
}

// Đọc thời gian chờ Google yêu cầu (RetryInfo.retryDelay hoặc "retry in Xs")
function parseRetryDelay(data, msg) {
  try {
    const details = data && data.error && data.error.details;
    if (Array.isArray(details)) {
      for (const d of details) {
        if (d.retryDelay) { const m = String(d.retryDelay).match(/([\d.]+)\s*s/); if (m) return Math.ceil(parseFloat(m[1]) * 1000); }
      }
    }
  } catch {}
  const m = (msg || '').match(/retry in ([\d.]+)\s*s/i);
  return m ? Math.ceil(parseFloat(m[1]) * 1000) : 0;
}

async function callGemini(model, apiKey, body, retries = 4, onRetry = null) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let res, text, data = null;
    try {
      res = await fetch(endpoint(model, apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      text = await res.text();
      try { data = JSON.parse(text); } catch { data = null; }
    } catch (netErr) {
      // lỗi mạng → coi như tạm thời
      lastErr = netErr; lastErr.status = 0;
      if (attempt < retries) { const w = 1500 * Math.pow(2, attempt); if (onRetry) try { onRetry({ status: 0, waitMs: w, attempt }); } catch {} await sleep(w); continue; }
      throw lastErr;
    }
    if (res.ok) return data;

    const msg = (data && data.error && data.error.message) || text || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.body = data;
    if (isTransient(res.status, msg) && attempt < retries) {
      // 429: chờ đúng thời gian Google yêu cầu; lỗi khác: backoff luỹ thừa
      const want = res.status === 429 ? parseRetryDelay(data, msg) : 0;
      const wait = Math.min((want || 1500 * Math.pow(2, attempt)) + 500, 65000);
      if (onRetry) try { onRetry({ status: res.status, waitMs: wait, attempt }); } catch {}
      await sleep(wait);
      lastErr = err;
      continue;
    }
    throw err;
  }
  throw lastErr;
}

// ---------- TEXT ----------
async function generateText({ apiKey, model, systemInstruction, userPrompt, temperature = 0.9, json = false, maxOutputTokens = 8192, thinkingBudget = 0, retries = 4, onRetry = null }) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    generationConfig: { temperature, maxOutputTokens },
  };
  if (systemInstruction) body.systemInstruction = { parts: [{ text: systemInstruction }] };
  if (json) body.generationConfig.responseMimeType = 'application/json';
  // Tắt/giới hạn "thinking" của Gemini 2.5 để tránh ngốn hết token (gây MAX_TOKENS rỗng).
  if (thinkingBudget !== null && thinkingBudget !== undefined) {
    body.generationConfig.thinkingConfig = { thinkingBudget };
  }

  let data;
  try {
    data = await callGemini(model, apiKey, body, retries, onRetry);
  } catch (e) {
    if (e.status === 400 && body.generationConfig.thinkingConfig) {
      delete body.generationConfig.thinkingConfig;
      data = await callGemini(model, apiKey, body, retries, onRetry);
    } else {
      throw e;
    }
  }
  const cand = data.candidates && data.candidates[0];
  if (!cand) throw new Error('Gemini không trả về kết quả (có thể bị chặn bởi safety filter).');
  const parts = (cand.content && cand.content.parts) || [];
  const out = parts.map(p => p.text || '').join('').trim();
  if (!out) {
    const reason = cand.finishReason ? ` (finishReason: ${cand.finishReason})` : '';
    throw new Error('Gemini trả về nội dung rỗng' + reason + '.');
  }
  return out;
}

// ---------- IMAGE (Nano Banana) ----------
async function generateImage({ apiKey, model, prompt, referenceImages = [], aspectRatio = '16:9' }) {
  const parts = [{ text: prompt }];
  for (const img of referenceImages) {
    if (img && img.data) {
      parts.push({ inlineData: { mimeType: img.mimeType || 'image/png', data: img.data } });
    }
  }

  const baseBody = {
    contents: [{ role: 'user', parts }],
    generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
  };

  // Thử kèm imageConfig.aspectRatio (Nano Banana Pro / gemini-3 hỗ trợ). Nếu API từ chối thì retry không kèm.
  const withCfg = JSON.parse(JSON.stringify(baseBody));
  withCfg.generationConfig.imageConfig = { aspectRatio };

  let data;
  try {
    data = await callGemini(model, apiKey, withCfg);
  } catch (e) {
    if (e.status === 400) {
      data = await callGemini(model, apiKey, baseBody);
    } else {
      throw e;
    }
  }

  const cand = data.candidates && data.candidates[0];
  if (!cand) throw new Error('Không tạo được ảnh (model không trả candidate, có thể do safety filter).');
  const outParts = (cand.content && cand.content.parts) || [];
  const imgPart = outParts.find(p => p.inlineData && p.inlineData.data);
  if (!imgPart) {
    const txt = outParts.map(p => p.text).filter(Boolean).join(' ').slice(0, 200);
    throw new Error('Model không trả ảnh' + (txt ? ` (phản hồi: ${txt})` : '') + '.');
  }
  return { mimeType: imgPart.inlineData.mimeType || 'image/png', data: imgPart.inlineData.data };
}

// Kiểm tra API key bằng 1 request text nhỏ.
async function testKey({ apiKey, model }) {
  await generateText({ apiKey, model, userPrompt: 'Reply with the single word: OK', temperature: 0, maxOutputTokens: 256, thinkingBudget: 0 });
  return true;
}

module.exports = { generateText, generateImage, testKey };
