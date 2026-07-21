# Hướng dẫn viết SKILL tương thích với tool "Bible Image Flow"

> **Dán toàn bộ file này vào Claude chat trước khi nhờ Claude viết skill mới.**
> Nó mô tả chính xác cách tool tiêu thụ skill và "hợp đồng output" bắt buộc, để skill Claude viết ra cắm vào tool là chạy được ngay, không phải sửa.

---

## 0. Tool này là gì (để Claude hiểu ngữ cảnh)

Một app desktop (Electron) sản xuất video YouTube theo dây chuyền:

```
Chủ đề → Kịch bản (script skill) → Prompt ảnh (image skill) → Tạo ảnh hàng loạt (Nano Banana/Flow)
                 ↘ Giọng đọc (VoiceBox TTS)   ↘ Thumbnail (thumbnail skill)   ↘ SEO metadata
```

Tool **đa niche**: mỗi "niche/style" = 1 bộ skill (script + image, tùy chọn thêm thumbnail).
Ví dụ niche đang có: *Bible Explainer* (watercolor, 25 phút). Niche mới ví dụ: *Curiosity Explainer* (stick figure, 6–10 phút).

---

## 1. Tool nạp skill như thế nào (RẤT QUAN TRỌNG)

1. Mỗi skill là **một file `SKILL.md`** (có YAML frontmatter + nội dung).
2. Tool đọc **nguyên văn** `SKILL.md` và dùng nó làm **system prompt** cho Gemini.
3. Tool **tự động nối thêm** một khối **"AUTONOMOUS MODE"** vào cuối system prompt để **ghi đè phần tương tác** của skill, rồi gửi kèm **user payload** (chủ đề / script / config).
4. Gemini chạy **một lần (single-shot)**, **không hỏi lại, không dừng chờ phê duyệt**, và phải trả về **đúng định dạng output** mà tool kỳ vọng.

### Hệ quả bắt buộc khi viết skill
- ✅ Skill **được phép** mô tả nhiều "phases" để định hướng tư duy.
- ❌ Nhưng output cuối **KHÔNG được** hỏi người dùng, KHÔNG in tên phase, KHÔNG in bảng config, KHÔNG in chú thích.
- ✅ Output cuối **chỉ chứa đúng artifact** (kịch bản sạch HOẶC JSON đúng schema). Tool sẽ tự lo phần hỏi config qua giao diện.
- ❌ TUYỆT ĐỐI không bọc JSON trong ```code fences```. Trả JSON trần.

> Tóm gọn: **viết skill như bình thường, nhưng đảm bảo nó có thể chạy trọn vẹn không cần input người dùng và output cuối là artifact thuần.**

---

## 2. Các "slot" skill mà tool hỗ trợ + HỢP ĐỒNG OUTPUT

Tool có 4 loại slot. Khi viết skill mới, xác định nó thuộc loại nào và tuân thủ đúng hợp đồng output của loại đó.

### 2.1. SCRIPT skill (sinh kịch bản)
**Tool gửi vào (user payload):** `TOPIC`, `LENGTH (phút)`, `TONE`.
**Phải trả về:** văn bản thuần (không markdown, không JSON).

Hợp đồng:
- **Dòng đầu tiên:** `TITLE: <tiêu đề>`
- Từ dòng 2 trở đi: **toàn bộ kịch bản voiceover-ready**, 100% sạch:
  - KHÔNG `[PAUSE]`, `[BEAT]`, `[brackets]` bất kỳ, KHÔNG production notes, KHÔNG header, KHÔNG tên phase.
  - Pause/nhấn xử lý bằng **dấu câu tự nhiên** (`.` `—` `...`), câu ngắn, fragment.
  - Ngôn ngữ output = ngôn ngữ đích của niche (thường **English**).
- KHÔNG in câu kết kiểu "SCRIPT COMPLETED...".

### 2.2. IMAGE-PROMPT skill (sinh prompt ảnh từ kịch bản)
**Tool gửi vào:** `script` (toàn bộ kịch bản), `total` (số ảnh), `distribution` (phân bổ theo parts), `sceneType`, `textLabels`.
**Phải trả về:** **DUY NHẤT 1 object JSON** (không fences), theo schema:

```json
{
  "images": [
    {
      "index": 1,
      "part": 1,
      "title": "tiêu đề ngắn của cảnh",
      "prompt": "full English image prompt theo style của niche",
      "negative_prompt": "English negative prompt",
      "narration": "đoạn lời NGUYÊN VĂN trích từ script cho ảnh này"
    }
  ]
}
```

Hợp đồng:
- Mảng `images` có **đúng `total` phần tử** (không thừa thiếu).
- `prompt` và `negative_prompt` **bằng tiếng Anh**, theo đúng **style ảnh của niche** (vd watercolor / stick figure / cinematic...).
- **`narration` là cốt lõi để đồng bộ video:** chia `script` thành đúng `total` đoạn **liền mạch, không bỏ sót, không trùng, không thêm chữ**; nối `narration` theo `index` phải **tái tạo đúng toàn bộ script**. Giữ nguyên ngôn ngữ gốc của script.
- `part` là số thứ tự phân đoạn (theo `distribution` tool gửi). Nếu niche không chia parts rõ thì đánh số hợp lý.

### 2.3. THUMBNAIL skill (tùy chọn)
**Tool gửi vào:** `title`, `script`.
**Phải trả về:** JSON trần:

```json
{
  "thumbnails": [
    {
      "variation": "A",
      "pattern": "tên pattern",
      "rationale": "1 câu vì sao hợp",
      "overlay_text": "chữ ngắn để thêm bằng Canva",
      "prompt_with_text": "full English prompt CÓ chữ trong ảnh",
      "prompt_without_text": "full English prompt KHÔNG chữ"
    }
  ]
}
```
- Đúng **3 phần tử** (variation A/B/C), 3 pattern khác nhau. Prompt tiếng Anh, 16:9.

### 2.4. TEXT-GENERIC skill (vd SEO metadata)
Trả về 1 object JSON trần theo schema do tool quy định cho tính năng đó (vd `titles`, `description_intro`, `tags`, `chapters`...). Khi cần loại này, hỏi rõ schema.

---

## 3. Định dạng file SKILL.md (frontmatter)

```markdown
---
name: ten-skill-kebab-case
description: >
  Mô tả 2–4 câu skill làm gì, cho niche/audience nào, output ngôn ngữ gì,
  voiceover-ready hay JSON. LIỆT KÊ trigger keywords để dễ gọi.
  Nêu rõ "chạy đủ N phases" và câu kết (nếu có) — nhưng nhớ tool sẽ ghi đè
  phần tương tác bằng AUTONOMOUS MODE.
---

# Tên Skill

[Nội dung skill: role, style guide, các phases, nguyên tắc viết, ví dụ...]
```

Quy ước đặt tên file để khớp tool: `<chucnang>-<niche>.md`, ví dụ:
- `script-curiosity-explainer.md`
- `image-curiosity-explainer.md`
- `thumbnail-curiosity-explainer.md`

---

## 4. Quy tắc chung (áp dụng mọi skill)

1. **Self-contained, single-shot:** chạy trọn không cần hỏi người dùng.
2. **Output thuần artifact:** không chú thích, không tên phase, không câu "COMPLETED".
3. **JSON là JSON trần:** không ```fences```, không text trước/sau, đúng key, đúng số phần tử.
4. **Ngôn ngữ:** kịch bản & narration theo ngôn ngữ đích (thường English); prompt ảnh/thumbnail **luôn English**.
5. **Style ảnh phải nhất quán** trong mọi prompt của niche (mô tả "DNA style" rõ ràng trong skill).
6. **Giữ nhân vật/chủ thể nhất quán** giữa các ảnh nếu niche có nhân vật.
7. **Bám sát script:** image prompt phải minh hoạ đúng đoạn `narration` tương ứng.

---

## 5. Bộ khung mẫu (copy để Claude điền)

### 5a. Khung SCRIPT skill
```markdown
---
name: script-<niche>
description: > ... triggers ...
---
# Script <Niche>
## Style / DNA kênh
[độ dài, tone, audience, format tiêu đề]
## Các phases (nội bộ — không in ra)
PHASE 1 Topic → ... PHASE N Final Clean
## Nguyên tắc viết (hook, nhịp câu, analogies, outro...)
## OUTPUT CONTRACT
- Dòng đầu: `TITLE: ...`
- Sau đó: kịch bản English sạch, voiceover-ready, không brackets.
```

### 5b. Khung IMAGE-PROMPT skill
```markdown
---
name: image-<niche>
description: > ... triggers ...
---
# Image <Niche>
## STYLE SIGNATURE (DNA ảnh — bắt buộc xuất hiện trong mọi prompt)
[vd: stick figure, flat 2D, bold outline, nền phẳng, 16:9...]
## Negative prompt chuẩn
## OUTPUT CONTRACT
- Chỉ trả JSON {images:[...]} đúng `total` phần tử.
- Mỗi item: index, part, title, prompt(EN), negative_prompt(EN), narration(nguyên văn từ script).
- narration nối lại = đúng toàn bộ script.
```

---

## 6. Checklist trước khi giao skill cho tool

- [ ] Có frontmatter `name` + `description` (kèm triggers)?
- [ ] Chạy được single-shot, không hỏi người dùng?
- [ ] SCRIPT: dòng đầu `TITLE:`, phần sau sạch, 0 brackets?
- [ ] IMAGE: JSON trần, đúng `total` phần tử, có `narration` tái tạo đủ script?
- [ ] Prompt ảnh/thumbnail bằng English, style nhất quán?
- [ ] Không in tên phase / chú thích / câu "COMPLETED" trong output?

---

## 7. Cách nạp skill vào tool (cho người dùng, không phải Claude)

1. Lưu nội dung Claude trả về thành `skills/<chucnang>-<niche>.md` trong thư mục tool.
2. Trong `lib/skills.js`, thêm hàm bọc tương ứng (theo mẫu các hàm có sẵn: `scriptSystemPrompt`, `imageSystemPrompt`, `thumbnailSystemPrompt`) — phần "AUTONOMOUS MODE" + schema đã có sẵn để tái dùng.
3. Khai báo niche mới ở dropdown Bước 1 để rẽ nhánh sang skill này.

> Phần 7 là việc của tool/người dev. Phần 1–6 là việc Claude cần tuân khi **viết** skill.
