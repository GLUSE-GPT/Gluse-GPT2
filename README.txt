GLUSE GPT V3.9 VISION — FULL SOURCE
==================================

BẢN NÀY GỒM ĐỦ SOURCE, KHÔNG PHẢI PATCH:
- index.html                 Giao diện AI responsive, Markdown, code actions, HTML preview tĩnh
- server.js                  Gemini streaming API, tài khoản, credit, reward key, giới hạn request
- gluse-v39-vision.js        Upload ảnh + bảng tài khoản/credit + kiểm tra key
- package.json               Node.js 18+
- render.yaml                Cấu hình Render
- .env.example               Mẫu biến môi trường
- REWARD-PROVIDER-CONTRACT.txt Hợp đồng webhook thưởng

CÀI ĐẶT TRÊN RENDER
-------------------
1. Đưa TOÀN BỘ file trong thư mục gluse_v39 lên cùng một thư mục gốc trong GitHub.
2. Tạo PostgreSQL database và lấy Internal Database URL (hoặc URL được Render hướng dẫn).
3. Trong Web Service > Environment, cấu hình:
   GEMINI_API_KEY       = API key Gemini hiện tại của bạn
   DATABASE_URL        = URL PostgreSQL
   APP_PUBLIC_URL       = URL HTTPS của web, ví dụ https://ten-web.onrender.com
   COOKIE_SECURE        = 1
   REWARD_LINK_URL      = URL nhiệm vụ từ nhà cung cấp (để trống nếu chưa tích hợp)
   REWARD_WEBHOOK_SECRET= Secret webhook do nhà cung cấp thống nhất
4. Build Command: npm install
   Start Command: npm start
5. Deploy. Mở /health, kiểm tra version 3.9 và credits=true.

LƯU Ý QUAN TRỌNG
----------------
- Không đưa GEMINI_API_KEY vào index.html hoặc JavaScript chạy trên trình duyệt.
- Hệ thống tài khoản/credit cần PostgreSQL. Không có DATABASE_URL thì các API tài khoản/credit sẽ bị tắt.
- Mỗi tài khoản mới được 15 credit; mỗi yêu cầu chat trừ 1 credit.
- Mỗi ngày tối đa 5 lần bắt đầu nhiệm vụ thưởng; mỗi callback hợp lệ tạo key +5 credit.
- Nhà cung cấp nhiệm vụ phải gọi webhook server với JSON có state, status="completed" và header X-GLUSE-SIGNATURE = sha256=<HMAC-SHA256(raw-body, secret)>.
- Chỉ chuyển về trang thành công KHÔNG tự cấp credit. Phải có webhook chữ ký hợp lệ.
- Device ID là mã của hồ sơ trình duyệt (localStorage), không phải mã phần cứng bất biến. Xóa dữ liệu trang web có thể làm mất mã này.
- Key hết hạn sau 30 phút, chỉ đổi một lần, và phải khớp tài khoản + mã hồ sơ trình duyệt.
- Mỗi yêu cầu chat bị giới hạn 30 lần/phút theo IP trong tiến trình máy chủ. Giới hạn này tự đặt lại khi máy chủ khởi động lại.
- Upload tối đa 3 ảnh/tin nhắn; mỗi ảnh tối đa 3 MB sau nén; tổng ảnh tối đa 6 MB.
- Giới hạn chat: 150 tin nhắn, 500.000 ký tự/tin nhắn, 1.500.000 ký tự tổng, request 10 MB.
- Token đầu ra thực tế còn phụ thuộc model Gemini và quota API. Không có bảo đảm 150.000 output tokens.

KIỂM TRA
--------
- GET /health: kiểm tra phiên bản và giới hạn.
- GET /api/account/me: cần đăng nhập.
- Không commit file .env hoặc API key thật vào GitHub.
