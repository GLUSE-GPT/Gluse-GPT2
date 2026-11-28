GLUSE GPT V3.7 EXTREME — SERVER PATCH

CÁCH ÁP DỤNG
1. Sao lưu project hiện tại.
2. Thay server.js, package.json và render.yaml bằng file trong gói này.
3. Giữ index.html hiện tại; áp dụng FRONTEND-PATCH.txt nếu chưa áp dụng bản tối ưu stream.
4. Render: Build Command = npm install; Start Command = npm start.
5. Giữ GEMINI_API_KEY trong Render → Environment. Không đưa API key vào index.html hoặc gửi key trong chat.
6. Deploy lại, mở /health và xác nhận version 3.7 cùng các giới hạn.

GIỚI HẠN V3.7
- Request JSON: 10 MB
- Tối đa 150 tin nhắn/request
- Tối đa 500.000 ký tự/tin nhắn
- Tối đa 1.500.000 ký tự tổng hội thoại
- Output: Fast 16.384; Smart 32.768; Deep 65.536 tokens
- Timeout upstream: 120 giây

VỀ YÊU CẦU 150.000 TOKENS
Không đặt maxOutputTokens=150.000 vì Gemini 3.8 Flash có mức output tối đa 65.536 tokens. Đặt 150.000 có thể khiến API từ chối request; V3.7 dùng mức tối đa model công bố ở chế độ Deep. Mức thực tế còn phụ thuộc model đang được cấp quyền, quota và giới hạn tài khoản Google.

LƯU Ý
- 500.000 ký tự/tin nhắn là giới hạn server; 1.500.000 ký tự là tổng lịch sử gửi lên trong một request.
- 10 MB là kích thước JSON request, không phải dung lượng lịch sử lưu vô hạn trên trình duyệt.
- Yêu cầu càng dài càng có thể chậm và tiêu thụ nhiều quota/API usage.
- Đây là patch backend + hướng dẫn frontend, không phải full source ZIP có index.html gốc.
