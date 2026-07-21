const fs = require('fs');
const path = require('path');

let SKILLS_DIR = path.join(__dirname, '..', 'skills');
function setSkillsDir(dir) { SKILLS_DIR = dir; }

function loadSkill(name) {
  const p = path.join(SKILLS_DIR, `${name}.md`);
  return fs.readFileSync(p, 'utf8');
}

// ---- ĐỊNH NGHĨA NICHE: mỗi niche = 1 skill script + style ảnh riêng ----
const NICHES = {
  bible: {
    label: 'Bible Explainer',
    scriptSkill: 'script-bible-explainer',
    scriptNote: 'Chạy NỘI BỘ toàn bộ 6 phases (Topic → Research → Outline → Draft → Humanization → Final Clean).',
    imageSkill: 'image-bible-explainer',
    imageStyle: 'style "Watercolor Bible Illustration" (watercolor, hand-drawn black ink outlines, white/cream background, limited warm palette burnt orange + deep navy + cream, subject floats on white, 16:9), giữ nhân vật nhất quán giữa các ảnh',
    parts: 6,
  },
  curiosity: {
    label: 'Curiosity Explainer',
    scriptSkill: 'curiosity-explainer',
    scriptNote: 'Chạy NỘI BỘ toàn bộ 5 phases (Topic Hook → Research/Outline → Draft → Title/Thumbnail/Description → Final Clean). KHÔNG in title-options/thumbnail-brief/description vào output kịch bản.',
    imageSkill: null, // chưa có skill ảnh riêng — dùng style inline bên dưới
    imageStyle: 'style "Stick Figure Explainer" (minimal flat 2D vector illustration, bold simple black outlines, simple stick-figure characters, flat solid pastel background, generous clean negative space, modern Kurzgesagt-lite explainer look, 16:9), giữ thiết kế nhân vật stick-figure nhất quán giữa các ảnh',
    parts: 5,
  },
  ancient: {
    label: 'Ancient Humans (Doodle)',
    scriptSkill: 'script-ancient-humans',
    scriptNote: 'Chạy NỘI BỘ 5 phases (Frame topic → Evidence → Arc → Draft → Final clean). Narration NGÔI THỨ HAI ("you/your ancestors"), voiceover-ready, có ≥3 nguồn nghiên cứu THẬT. Dòng đầu là TITLE:.',
    imageSkill: null,
    imageStyle: 'style "Hand-drawn Doodle Explainer" (black ink doodle line-art, simple hand-drawn cartoon/stick figures, sketchy marker outlines, white notebook-paper background, minimal flat doodles, one or two limited accent colors, whiteboard-animation look, lots of clean white space, 16:9), giữ nét vẽ doodle nhất quán giữa các ảnh',
    parts: 5,
  },
};
function getNiche(n) { return NICHES[n] || NICHES.bible; }
function listNiches() { return Object.entries(NICHES).map(([id, c]) => ({ id, label: c.label })); }

// ---- SCRIPT: bọc skill thành chế độ chạy tự động, chỉ xuất kịch bản sạch ----
function scriptSystemPrompt(niche = 'bible') {
  const cfg = getNiche(niche);
  const skill = loadSkill(cfg.scriptSkill);
  return `${skill}

==================================================================
CHẾ ĐỘ TỰ ĐỘNG (AUTONOMOUS MODE) — GHI ĐÈ PHẦN TƯƠNG TÁC CỦA SKILL:
- KHÔNG hỏi lại, KHÔNG dừng chờ phê duyệt giữa các phase.
- ${cfg.scriptNote}
- CHỈ XUẤT RA kịch bản cuối cùng đã được làm sạch: văn xuôi tiếng Anh 100% sạch, voiceover-ready.
- TUYỆT ĐỐI KHÔNG in tiêu đề phase, ghi chú, bảng tracking, dấu ngoặc vuông [], hay câu kết kiểu "SCRIPT COMPLETED..." / "READY FOR ANIMATION".
- Dòng đầu tiên là TITLE: <tiêu đề>. Từ dòng thứ hai trở đi là toàn bộ kịch bản voiceover thuần văn xuôi, không markdown.`;
}

function scriptUserPrompt({ topic, length, tone }) {
  return `TOPIC: ${topic}
LENGTH: ${length} minutes
TONE: ${tone}

Hãy viết kịch bản hoàn chỉnh ngay theo CHẾ ĐỘ TỰ ĐỘNG.`;
}

// ---- IMAGE: bọc skill thành bộ sinh prompt JSON ----
function imageSystemPrompt(niche = 'bible') {
  const cfg = getNiche(niche);
  const base = cfg.imageSkill ? `${loadSkill(cfg.imageSkill)}\n\n` : '';
  return `${base}==================================================================
CHẾ ĐỘ TỰ ĐỘNG (AUTONOMOUS MODE) — SINH PROMPT ẢNH TỪ KỊCH BẢN:
- KHÔNG hỏi config (đã cung cấp sẵn trong message của user).
- KHÔNG in bảng mật độ, KHÔNG in các phase, KHÔNG in văn bản giải thích.
- CHỈ trả về JSON đúng schema dưới đây, không kèm chữ nào khác, không markdown fences.
- Số phần tử mảng "images" PHẢI bằng đúng tổng số ảnh yêu cầu.
- Mọi "prompt" và "negative_prompt" PHẢI bằng TIẾNG ANH, theo đúng ${cfg.imageStyle}.
- CHỐNG TRÙNG LẶP: MỖI prompt phải MÔ TẢ MỘT CẢNH KHÁC BIỆT RÕ RỆT — khác nhau về bối cảnh, hành động, GÓC MÁY (wide/close-up/high-angle/low-angle), bố cục, ánh sáng, số nhân vật. TUYỆT ĐỐI KHÔNG lặp lại cùng một cảnh/bố cục cho nhiều ảnh. Nếu kịch bản nhắc lại 1 cảnh, hãy thể hiện bằng góc nhìn/khoảnh khắc KHÁC.
- QUAN TRỌNG cho đồng bộ video: mỗi ảnh PHẢI kèm trường "narration" = đoạn lời CHÍNH XÁC, NGUYÊN VĂN, LIỀN MẠCH trích từ SCRIPT mà ảnh này minh hoạ. Khi nối "narration" của tất cả ảnh theo thứ tự index thì phải TÁI TẠO ĐÚNG toàn bộ SCRIPT, KHÔNG bỏ sót, KHÔNG trùng lặp, KHÔNG thêm chữ. Tức là chia SCRIPT thành đúng N đoạn liền nhau, mỗi đoạn gắn 1 ảnh. "narration" giữ nguyên ngôn ngữ của script.

SCHEMA JSON (BẮT BUỘC):
{
  "images": [
    {
      "index": <số thứ tự bắt đầu từ 1>,
      "part": <số phân đoạn, 1-${cfg.parts}>,
      "title": "<tiêu đề ngắn của cảnh>",
      "prompt": "<full English image prompt cho Google Flow / Nano Banana>",
      "negative_prompt": "<English negative prompt>",
      "narration": "<đoạn lời nguyên văn từ SCRIPT cho ảnh này>"
    }
  ]
}`;
}

function imageUserPrompt({ script, total, distribution, sceneType, textLabels }) {
  return `CONFIG ĐÃ CHỐT:
- TỔNG SỐ ẢNH: ${total}
- PHÂN BỔ: ${distribution}
- SCENE TYPE: ${sceneType}
- TEXT LABELS: ${textLabels}

SCRIPT:
"""
${script}
"""

Trả về DUY NHẤT object JSON đúng schema với mảng "images" gồm đúng ${total} phần tử.`;
}

// ---- THUMBNAIL: bọc skill thành bộ sinh prompt thumbnail JSON ----
function thumbnailSystemPrompt() {
  const skill = loadSkill('thumbnail-bible-explainer');
  return `${skill}

==================================================================
CHẾ ĐỘ TỰ ĐỘNG (AUTONOMOUS MODE) — GHI ĐÈ PHẦN TƯƠNG TÁC CỦA SKILL:
- KHÔNG hỏi 2 input (Title + Script đã có sẵn trong message của user).
- KHÔNG in phase, KHÔNG in văn bản giải thích, KHÔNG in câu kết.
- Chạy nội bộ đủ các phase, tự chọn 3 PATTERN KHÁC NHAU phù hợp nhất, rồi CHỈ trả về JSON đúng schema dưới đây (không markdown fences).
- Mọi prompt PHẢI bằng TIẾNG ANH, đúng style WATERCOLOR (white/cream background, serif typography Cinzel/Playfair, navy + burnt orange), 16:9.

SCHEMA JSON (BẮT BUỘC):
{
  "thumbnails": [
    {
      "variation": "A",
      "pattern": "<tên 1 trong 6 pattern>",
      "rationale": "<1 câu vì sao hợp>",
      "overlay_text": "<chữ ngắn để thêm bằng Canva, vài từ>",
      "prompt_with_text": "<full English Flow prompt, có chữ trong ảnh>",
      "prompt_without_text": "<full English Flow prompt, KHÔNG chữ để thêm Canva>"
    }
  ]
}
→ Mảng "thumbnails" gồm ĐÚNG 3 phần tử (variation A, B, C) với 3 pattern khác nhau.`;
}

function thumbnailUserPrompt({ title, script }) {
  return `VIDEO TITLE: ${title}

FULL SCRIPT:
"""
${script}
"""

Trả về DUY NHẤT object JSON đúng schema với mảng "thumbnails" gồm 3 variation (A/B/C), 3 pattern khác nhau.`;
}

// ---- SEO: sinh metadata YouTube tối ưu cho khán giả US English ----
function seoSystemPrompt() {
  return `Bạn là chuyên gia YouTube SEO cho kênh "Bible Explainer" nhắm khán giả NÓI TIẾNG ANH (US/UK/AU/CA).
Mục tiêu: tối đa hoá hiển thị (impressions) + CTR + watch time với khán giả Mỹ. RPM cao.

Toàn bộ output BẰNG TIẾNG ANH (trừ không có gì tiếng Việt). Trả về DUY NHẤT object JSON đúng schema, không markdown, không giải thích.

QUY TẮC:
- "titles": 5 tiêu đề ≤ 65 ký tự, có từ khoá tìm kiếm + yếu tố tò mò/cảm xúc. Phong cách "Every X Explained" / curiosity gap. Không clickbait sai sự thật.
- "description_intro": 2–3 đoạn (~150+ từ). 150 KÝ TỰ ĐẦU phải chứa từ khoá chính + lời hứa (vì YouTube/Google index đoạn đầu). Tự nhiên, không nhồi nhét.
- "cta": 1–2 câu kêu gọi subscribe + comment (câu hỏi mở).
- "tags": 15 tag tiếng Anh (cụm từ khoá + biến thể + tên nhân vật/chủ đề). Mỗi tag 1–4 từ.
- "hashtags": 3–5 hashtag (#Bible #Christian ...).
- "pinned_comment": 1 câu hỏi gây tương tác để ghim.
- "chapters": 5–9 chương. Mỗi chương { "label": "<tên chương ngắn tiếng Anh>", "start_excerpt": "<trích NGUYÊN VĂN 4–8 từ đầu của đoạn mở chương, copy đúng từ SCRIPT>" }. Chương đầu là phần mở đầu. start_excerpt PHẢI xuất hiện đúng trong SCRIPT để định vị thời điểm.

SCHEMA:
{
  "titles": ["..."],
  "description_intro": "...",
  "cta": "...",
  "tags": ["..."],
  "hashtags": ["#..."],
  "pinned_comment": "...",
  "chapters": [{"label":"...","start_excerpt":"..."}]
}`;
}

function seoUserPrompt({ title, script }) {
  return `VIDEO TITLE (gợi ý hiện tại): ${title}

SCRIPT:
"""
${script}
"""

Trả về DUY NHẤT object JSON đúng schema. Mọi nội dung tiếng Anh.`;
}

module.exports = {
  setSkillsDir,
  loadSkill,
  listNiches,
  scriptSystemPrompt,
  scriptUserPrompt,
  imageSystemPrompt,
  imageUserPrompt,
  thumbnailSystemPrompt,
  thumbnailUserPrompt,
  seoSystemPrompt,
  seoUserPrompt,
};
