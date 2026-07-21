# 🍌 Bible Image Flow — Tạo ảnh hàng loạt bằng Nano Banana (Gemini)

Desktop app (Electron) chạy đúng flow:

**Chủ đề → Kịch bản (skill `script-bible-explainer`) → Prompt ảnh (skill `image-bible-explainer`) → Tạo ảnh hàng loạt bằng Nano Banana → Tự động lưu xuống thư mục.**

Tool nhúng trực tiếp 2 skill của bạn (trong thư mục `skills/`) làm system prompt cho Gemini, nên kết quả bám đúng phương pháp watercolor Bible storybook.

## Cài đặt

```powershell
npm install
npm start
```

Lần đầu mở: bấm **⚙️ Cài đặt API**, dán **Gemini API key** (lấy ở https://aistudio.google.com → *Get API key*), bấm **Kiểm tra key** rồi **Lưu**.

## Model

| Vai trò | Mặc định | Nâng cao |
|---|---|---|
| Text (script + prompt) | `gemini-2.5-flash` | `gemini-2.5-pro` |
| Ảnh (Nano Banana) | `gemini-2.5-flash-image` | `gemini-3-pro-image-preview` (Nano Banana Pro) |

Đổi trong **Cài đặt API** nếu cần.

## Cách dùng

1. **Bước 1** — Nhập chủ đề + chọn tổng số ảnh (5–200), kiểu phân bổ, loại scene, text labels. Bấm *Tạo kịch bản*.
2. **Bước 2** — Xem/sửa kịch bản tiếng Anh (voiceover-ready). Bấm *Sinh prompt ảnh*.
3. **Bước 3** — Danh sách prompt (1 prompt = 1 ảnh), sửa được từng cái. Bấm *Tạo ảnh hàng loạt*.
4. **Bước 4 — Tạo ảnh trong Google Flow (bán tự động)**: bấm *Mở Google Flow*, rồi dùng khung "Đang làm" để chạy lần lượt — bấm **✓ Copy & tiếp theo**, dán vào Flow, tạo & tải ảnh. Mỗi prompt copy xong tự đánh dấu ✓ và nhảy sang prompt kế. Nút *Lưu prompt + kịch bản* xuất `_prompts.txt`, `_prompts.json`, `_script.txt` ra thư mục để tham chiếu.

> Cách này dùng gói **Pro của Google Flow/Gemini trên web** → không tốn phí API. Tool lo phần nặng (kịch bản + toàn bộ prompt + theo dõi tiến độ), bạn chỉ dán & tải.

5. **Bước 5 — Ghép video (ảnh khớp giọng đọc)**: chọn thư mục ảnh đã tải từ Flow → tool đọc TTS **từng đoạn lời** (narration) ứng với từng ảnh → độ dài mỗi ảnh = độ dài đoạn đọc của nó → **khớp tuyệt đối**, rồi ghép thành **MP4 1920×1080** (ffmpeg, có thanh tiến độ) + tự mở thư mục.

> Để Bước 5 đồng bộ chuẩn, hãy sinh prompt ở Bước 3 (mỗi ảnh kèm "narration" — đoạn kịch bản nó minh hoạ). Đặt tên ảnh theo thứ tự (001, 002…) để khớp đúng prompt.

## Giọng đọc (VoiceBox)

Ở **Bước 2 (Kịch bản)** có khu **🔊 Giọng đọc** nối tới VoiceBox local (`http://127.0.0.1:17493`, đổi trong Cài đặt):

- Chọn **Engine** (kokoro, qwen, chatterbox…) → **Giọng** nạp tự động từ preset của engine đó → **Ngôn ngữ**.
- Hoặc chọn **profile có sẵn** (ghi đè engine + giọng).
- Bấm **🎙️ Tạo giọng đọc** → tool gửi kịch bản sang VoiceBox, nghe thử ngay trong app, rồi **💾 Lưu file audio** (.wav).
- Khi chọn engine+giọng trực tiếp, tool tự tạo (hoặc tái dùng) một profile preset tương ứng trong VoiceBox.

> VoiceBox phải đang chạy. Trạng thái kết nối hiển thị ngay cạnh tiêu đề khu giọng đọc.

## Lưu ý quota

- **Text (kịch bản + prompt)**: chạy được trên gói **free** (`gemini-2.5-flash`).
- **Ảnh qua API** (`gemini-2.5-flash-image` / `gemini-3-pro-image`): **không có free tier** — phải bật billing. Vì vậy mặc định tool đi đường **bán tự động qua Flow** để tận dụng gói Pro web.

## Tính năng

- **Stepper dán tuần tự**: copy từng prompt, tự đánh dấu đã tạo, thanh tiến độ X/Tổng.
- **Copy / mở Flow / Gemini / Whisk** một chạm.
- **Xuất prompt + kịch bản** ra file text/json.

## Đóng gói (tùy chọn)

```powershell
npm run build   # tạo installer .exe trong dist/
```

## Cấu trúc

```
main.js          Electron main + IPC + lưu file + tính phân bổ ảnh
preload.js       Cầu nối an toàn renderer ↔ main
lib/gemini.js    Gọi Gemini REST (text + image/nano banana)
lib/skills.js    Nạp skills/*.md, bọc thành system prompt chạy tự động
skills/*.md      Nội dung 2 skill của bạn (đã trích từ .skill)
src/             Giao diện (index.html, styles.css, renderer.js)
```

> Sửa nội dung trong `skills/*.md` là thay đổi luôn cách tool viết script/prompt — không cần đụng code.
