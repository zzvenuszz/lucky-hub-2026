# Kế hoạch cải tiến UX & hiệu năng Lucky Hub

Tài liệu này ghi lại các đợt cải tiến dựa trên rà soát giao diện ngày 03/12/2026.
Mỗi đợt giữ nguyên endpoint và logic nghiệp vụ, trừ khi ghi rõ.

## Đợt 1 — Đã triển khai

### Hiệu năng tab Phân công AI (tab load quá lâu)

Nguyên nhân: frontend gọi tuần tự 7 lần lấy model khả dụng cho 7 task, mỗi lần
lưu cấu hình lại tải lại toàn bộ, ô trọng số lưu theo từng phím gõ; phía server
truy vấn N+1, giải mã mọi API key và trả trùng model theo từng key.

- `AITaskMappingPanel`: bỏ 7 lần gọi `getAvailableModelsForTask`; chỉ tải
  cấu hình task + provider song song, model của provider tải riêng khi mở task.
  Lưu cấu hình cập nhật state tại chỗ từ phản hồi server. Ô trọng số chỉ lưu
  khi rời ô (blur) hoặc nhấn Enter.
- Server `getAvailableModelsForTask`: đường riêng cho giao diện quản trị —
  truy vấn theo lô (1 query provider, 1 query model), chỉ select trường cần,
  không giải mã API key, mỗi model một dòng kèm key active ưu tiên cao nhất.
  Đường gọi AI thật (`buildModelOptions`) không thay đổi.
- `GET /api/admin/ai/task-configs`: một query lấy cấu hình hiện có, chỉ tạo
  theo lô phần còn thiếu; provider chỉ select `name`/`providerId`.
- `getCachedModels`: chỉ select trường giao diện cần.

### Điều hướng & nhãn

- Không sửa đường dẫn/URL: địa chỉ web đi qua Cloudflare Worker rồi mới tải
  trang thật trên Render, thay đổi routing dễ gây lỗi nên giữ nguyên cơ chế
  điều hướng nội bộ hiện tại.
- Tab quản trị và mục cài đặt hệ thống luôn hiện nhãn chữ (không chỉ emoji),
  đổi tên: Phân quyền, Nhà cung cấp AI, Phân công AI, Nhật ký AI.
- Menu mobile dùng cùng tên với desktop: Quản lý hàng hoá, Bảng giá chung.
- `AILogPanel`: "Chế độ gỡ lỗi", "Dọn nhật ký".

### An toàn thao tác & trạng thái

- Sức khỏe: trạng thái đang tải/lỗi kèm nút thử lại, không hiện "chưa có dữ
  liệu" trước khi tải xong; modal cập nhật chỉ số hiện rõ hội viên đích và
  không dùng chỉ số của người khác làm gợi ý.
- Không thể xóa/xóa kho & hóa đơn của chính tài khoản đang đăng nhập
  (giao diện vô hiệu hóa nút, server `DELETE /api/users/:id` chặn tự xóa).
- Nút sửa/xóa bài viết có `aria-label`/`title` tiếng Việt.
- Tab Bán hàng: khi chưa có tồn kho, hiện thông báo rõ ràng kèm nút sang
  Kho hàng để nhập hàng (chế độ DEMO giữ nguyên).

### Tài liệu & bảo mật

- README bỏ phần giới thiệu mẫu và thông tin triển khai nội bộ.
- Thêm `.env.example` chỉ gồm tên biến môi trường.

## Đợt 2 — Bảo mật repo (cần xác nhận trước khi làm)

- Gỡ file `.env` khỏi Git (kể cả lịch sử) **sau khi** xác nhận biến môi trường
  đã được đặt đầy đủ trên host đang chạy, rồi xoay (rotate) mọi khóa từng nằm
  trong file đó. Repo đang công khai nên việc này nên làm sớm, nhưng không gỡ
  trước khi host có đủ biến để tránh sập dịch vụ.
- Rà soát các tài liệu nội bộ còn chứa thông tin vận hành/endpoint.

## Đợt 3 — UX còn lại

- Tách trang hồ sơ thành các tab: thông tin cá nhân, ngân hàng/QR, mã hội
  viên/người bảo trợ, cấp độ, mục tiêu/thành tích; nói rõ ai được đổi cấp độ.
- Danh sách hội viên/cộng đồng: tìm kiếm, sắp xếp, phân trang; bảng sức khỏe
  giảm cột trên màn hình hẹp, nút thao tác lớn hơn.
- Chuẩn hóa ngày tháng `dd/mm/yyyy` và nhãn tiếng Việt còn sót (ví dụ tiêu đề
  nhật ký AI, một số nhãn trong NDD/bán hàng); chú giải màu sắc/điểm cân đối
  và cảnh báo dữ liệu cũ trên dashboard.
- Trạng thái trống có hành động tiếp theo cho NDD, phân quyền, nhật ký kiểm
  toán; giải thích mô hình phân quyền ngay trong giao diện.
- Lối vào rõ ràng cho người dùng cuối đối với tính năng AI/Magic Mirror hiện
  mới có cấu hình trong quản trị.
- Kiểm chứng thêm: đăng ký/quên mật khẩu, xác nhận xóa/hủy/hoàn hàng, xuất
  hóa đơn, giao diện vai trò không phải admin, màn hình hẹp và dùng bàn phím.
