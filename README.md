# 商海起航 · Thương Hải Khởi Hàng

Trò chơi ôn tập Tiếng Trung Thương mại (Bài 1–3, 24 câu), nhiều người chơi cùng lúc bằng điện thoại, kiểu Kahoot.
Không cần cài thư viện, chỉ cần Node.js 18 trở lên.

## Chạy
    node server.js            # cổng 3000 (đổi bằng PORT=8080)
    HOST_PASSWORD=abc node server.js   # (tuỳ chọn) khóa quyền quản trò

1. Quản trò (máy nối máy chiếu) mở `http://<địa chỉ>/host` → **Tạo phòng mới** → hiện mã PIN.
2. Sinh viên mở `http://<địa chỉ>/` trên điện thoại (cùng WiFi, hoặc qua internet nếu đã deploy), nhập PIN, tên, tên công ty.
3. Quản trò bấm **Bắt đầu** và điều khiển bằng nút "Tiếp tục".

Địa chỉ cùng WiFi được in ra khi chạy server. Muốn chơi qua internet: deploy thư mục này lên Render, Railway, Fly.io… (chạy `node server.js`, hỗ trợ biến PORT).

## Luật (theo tài liệu hướng dẫn)
- Chặng 1 (8 câu): đúng +10 万元. Đúng ≥ 5 câu được 营业执照 +10 万元.
- Chặng 2 (8 câu): đúng +15 万元; người đúng nhanh nhất mỗi câu +5 ⚡.
- Chặng 3 (8 câu): đúng +20 万元; thẻ ★双倍卡 dùng 1 lần, bật trong 6 giây "đặt cược" trước câu hỏi: đúng ×2, sai −10.
- Thêm mới: thưởng tốc độ tối đa +5 mỗi câu; chuỗi đúng liên tiếp từ câu thứ 3 được +5 🔥.
- Xếp hạng cá nhân và hạng công ty (điểm trung bình các thành viên cùng tên công ty). Hòa điểm: nhiều câu đúng hơn, rồi tổng thời gian nhanh hơn.
- Dạng câu: trắc nghiệm, sắp xếp quy trình, điền từ, dịch câu (máy chủ tự chấm).

## Chống gian lận
- Đáp án chỉ nằm trên máy chủ; trình duyệt người chơi (và cả màn hình quản trò) không nhận đáp án cho tới khi câu hỏi đóng.
- Thứ tự lựa chọn và các bước được xáo riêng cho từng người, nên nhìn bài bạn bên cạnh không giúp ích.
- Máy chủ tính giờ, mỗi người chỉ gửi một lần, trả lời muộn bị từ chối.
- Chặn dán/sao chép trong ô nhập; rời tab/chuyển app khi đang làm bài bị ghi lại (⚠ trên màn hình quản trò) và mất thưởng tốc độ câu đó.
- Tên không được trùng, quản trò có thể mời người ra khỏi phòng ở sảnh chờ.
Lưu ý: không thể ngăn việc tra từ điển bằng thiết bị khác; hãy để thời gian ngắn và quản trò quan sát lớp.

## Sửa câu hỏi
Sửa `questions.json` (loại `mc`, `order`, `fill`, `translate`; `explain` là phần giải thích hiện sau mỗi câu), rồi chạy lại server.

## Kiểm thử
    PORT=3111 node server.js &  node test.js
Chạy 1 quản trò + 6 người chơi qua đủ 24 câu và kiểm tra chấm điểm, chống gửi lại, không lộ đáp án.
