# GLUSE GPT V3.5 EXTREME — Gemini Edition

## Deploy trên Render
1. Upload toàn bộ file trong thư mục này lên thư mục gốc của GitHub repository.
2. Render → New → Web Service → kết nối repository.
3. Runtime: `Node`; Build Command: `npm install`; Start Command: `npm start`.
4. Render → Environment → Add Environment Variable:
   - Key: `GEMINI_API_KEY`
   - Value: API key lấy từ Google AI Studio (chỉ dán vào Render, không gửi trong chat và không đưa vào HTML/GitHub).
5. Save, sau đó Deploy lại. Mở `/health` để kiểm tra server.

Google AI Studio: https://aistudio.google.com/app/apikey

## AI modes
- Fast: Gemini 3.5 Flash-Lite, ưu tiên tốc độ.
- Smart: Gemini 3.8 Flash.
- Deep: Gemini 3.8 Flash, giới hạn đầu ra cao hơn.
- Nếu model gặp lỗi tạm thời/không khả dụng, server thử model Flash dự phòng. Lỗi API key hoặc quyền truy cập sẽ báo rõ, không lặp fallback vô ích.
- Có thể đổi model bằng `GEMINI_MODEL_FAST`, `GEMINI_MODEL_SMART`, `GEMINI_MODEL_DEEP` trong Render Environment.

## Tính năng
- Gemini native API, xác thực đúng bằng header `x-goog-api-key`.
- Streaming từng đoạn; backend chuyển dữ liệu sang định dạng tương thích với giao diện chat hiện tại.
- Giữ giao diện GLUSE GPT, 3 chế độ AI, lịch sử cục bộ, tìm kiếm hội thoại, xuất Markdown, khung code và xem trước HTML.
- Không dùng Supabase, Express hoặc database; lịch sử lưu trong trình duyệt hiện tại.
- API key chỉ nằm ở server Render, không nằm trong JavaScript phía trình duyệt.

## Fix lỗi API key
Bản này dùng `GEMINI_API_KEY`, không dùng `OPENROUTER_API_KEY`. Nếu trước đó đã thêm biến OpenRouter, hãy thêm biến Gemini đúng tên, kiểm tra không có dấu ngoặc kép/khoảng trắng thừa, rồi Deploy lại. Không gửi key cho người khác.

## Lưu ý
Model miễn phí vẫn có giới hạn theo tài khoản, khu vực và thời điểm; fallback không đảm bảo hoạt động liên tục. Nếu gặp 401, kiểm tra key trong AI Studio và biến môi trường. Nếu gặp 403, kiểm tra quyền Gemini API của project. Nếu gặp 429, chờ quota hồi lại rồi thử sau.

Yêu cầu Node.js 18 trở lên.
