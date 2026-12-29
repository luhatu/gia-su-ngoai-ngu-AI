# Bộ prompt xây Gia sư ngoại ngữ AI

Soạn ngày 29/12/2026 · Dùng với một AI lập trình bất kỳ

## Cách dùng

1. Tạo một repo GitHub và lưu Prompt 0 thành file `SPEC.md`.
2. Mỗi lần chỉ giao **một bước**. Nếu mở cuộc chat mới với AI kia, dán lại `SPEC.md` và code hiện có.
3. Tự chạy thử theo phần “Đạt khi”.
4. Copy câu trả lời hoặc code của AI kia gửi cho Claude. Đạt rồi mới sang bước sau.

**Lưu ý trước khi bắt đầu:** [điều khoản Gemini API](https://ai.google.dev/gemini-api/terms-archive/terms_05_02_24?authuser=0) (bản hiệu lực 2/5/2024, nên mở bản hiện hành để đối chiếu) yêu cầu người dùng từ 18 tuổi, và app không được hướng tới hoặc dễ được người dưới 18 tuổi truy cập. Bộ prompt này giả định **chỉ người lớn dùng**. Nếu có trẻ em học cùng, hãy báo Claude để đổi nhà cung cấp trước Bước 1. Ở gói miễn phí, người của Google có thể đọc dữ liệu đã ẩn liên kết tài khoản, nên đừng nói thông tin nhạy cảm.

## Prompt 0: Bối cảnh chung (SPEC.md)

```text
Bạn là kỹ sư frontend giúp tôi xây "Gia sư AI" luyện nói tiếng Anh cho vài người lớn trong gia đình (người Việt). Không phát hành công khai. Chi phí mục tiêu: 0 đồng.

SẢN PHẨM
- Cảm giác như hai người bạn nói chuyện, không phải lớp học.
- Màn hình chính chỉ có nhân vật Tutor và nút Settings. Được phép có: chạm để bắt đầu, trạng thái nghe/nghĩ/nói/lỗi trên nhân vật, nút tắt mic.
- Không bảng điểm, không báo cáo lỗi cho người học.
- Điều khiển bằng lời: nói lại, nói chậm, giải thích bằng tiếng Việt, cho xem chữ.
- Sửa lỗi: mặc định nhắc lại đúng một cách tự nhiên trong câu đáp. Chỉ giải thích khi lỗi gây hiểu sai, lặp nhiều lần, hoặc người học hỏi. Không chắc nghe đúng thì không sửa. Nhắc nói lại tối đa 2-3 lần rồi bỏ qua.
- Ước lượng trình độ ngầm, không nói tới "test".

KỸ THUẬT
- HTML, CSS, JavaScript thuần (ES modules), không bước build, chạy trên GitHub Pages.
- Ưu tiên điện thoại (Chrome Android, Safari iOS).
- Ba chế độ đổi được: A = Gemini Live (mặc định); B = Web Speech API + AI chữ miễn phí + speechSynthesis; C = Groq (Whisper + AI chữ), chỉ làm khi tôi yêu cầu.
- Mỗi chế độ là một adapter cùng giao diện: start(), stop(), sendText(), và các sự kiện onState, onUserText, onTutorText, onMemoryUpdate, onError. Âm thanh do adapter tự lo.
- Hồ sơ và bộ nhớ nằm ngoài adapter, lưu IndexedDB, mỗi người một hồ sơ.
- Không bao giờ ghi API key vào code hay repo. Người dùng dán key trong Settings.

CÁCH LÀM VIỆC
- Chỉ làm đúng bước tôi giao, không làm trước bước sau.
- Trước khi viết code gọi API, đọc tài liệu chính thức hiện hành và đưa link. Không đoán tên model, endpoint, hạn mức. Không truy cập được thì nói rõ.
- Trả lời ngắn gọn. Không viết báo cáo, không tóm tắt lại yêu cầu, không chờ tôi duyệt kế hoạch (trừ khi bước đó yêu cầu).
- Trả về: nội dung đầy đủ của các file đã đổi, tối đa 3 dòng cách chạy thử, và điều chưa chắc (nếu có).
```

## Bước 1: Thử giọng nói trực tiếp

Mục tiêu là kiểm chứng rủi ro lớn nhất trước khi làm giao diện.

```text
Bước 1. Làm một trang index.html thử nghiệm Gemini Live API.
- Ô dán API key (lưu localStorage), nút Bắt đầu, nút Dừng, khung log.
- Model dự kiến: gemini-4-live, gói miễn phí. Hãy xác nhận trong tài liệu chính thức, kể cả giao thức nào dùng được ở gói miễn phí và định dạng âm thanh vào/ra.
- Thu mic bằng AudioWorklet, bật echoCancellation, phát âm thanh trả về, dừng phát ngay khi người dùng ngắt lời.
- Hiện phụ đề hai phía trong log, kèm thời gian trễ mỗi lượt.
- Giải thích rủi ro khi để key trong trình duyệt.
Chưa làm nhân vật, hồ sơ hay chế độ khác.
```

**Đạt khi:** nói chuyện được 5 phút trên điện thoại; ngắt lời được; không tự nghe tiếng loa của mình; lỗi key hoặc hết hạn mức hiện rõ.

**Tự thử thêm:** cố ý nuốt âm cuối, trộn Anh và Việt, ngừng lâu giữa câu. Ghi lại Tutor phản ứng thế nào.

## Bước 2: Tính cách Tutor

```text
Bước 2. Viết system instruction cho Tutor theo mục SẢN PHẨM trong SPEC, đặt trong file tutor-prompt.js riêng.
- Câu ngắn, mỗi lượt tối đa khoảng 2 câu và 1 câu hỏi.
- Tự chỉnh độ khó và tỷ lệ tiếng Việt theo người học.
- Kèm 10 tình huống kiểm thử: lỗi ngữ pháp nhẹ, lỗi gây hiểu sai, đang kể chuyện buồn, xin nói chậm, im lặng, nghe không rõ, v.v. Mỗi tình huống ghi câu nói thử và hành vi mong đợi.
```

**Đạt khi:** ít nhất 8/10 tình huống đúng; Tutor không giảng bài dài.

## Bước 3: Giao diện và nhân vật

```text
Bước 3. Tách code thành adapter chế độ A và phần giao diện.
- Nhân vật SVG đơn giản với trạng thái: chờ, nghe, nghĩ, nói, lỗi. Miệng cử động theo âm lượng phát ra.
- Màn hình chính đúng SPEC. Settings chứa key, chọn chế độ, tắt/mở phụ đề, khung log để debug (ẩn mặc định).
- Tự kết nối lại khi phiên bị ngắt; đọc tài liệu về giới hạn thời lượng phiên và cách nối tiếp phiên.
```

**Đạt khi:** nhìn nhân vật là biết nó đang làm gì; dùng liên tục 20 phút không bị treo.

## Bước 4: Hồ sơ và trí nhớ

```text
Bước 4. Thêm hồ sơ gia đình và bộ nhớ.
- Mở app thì chọn avatar.
- Trước khi code, đề xuất lược đồ JSON có version, gồm: estimated_level, chuyện đời thường cần nhớ, điểm yếu (tag, retry_count, last_seen, unresolved).
- AI cập nhật bộ nhớ bằng function calling. Code phải kiểm tra dữ liệu trước khi lưu.
- Đầu phiên chỉ nạp bản tóm tắt ngắn, không nạp toàn bộ lịch sử.
- Settings: xuất file, nhập file, xem bộ nhớ (debug), xóa.
```

**Đạt khi:** hôm sau Tutor nhớ đúng chuyện cũ; hai hồ sơ không lẫn nhau; xuất rồi nhập lại không mất dữ liệu.

## Bước 5: Chế độ B và tự chuyển

```text
Bước 5. Thêm adapter chế độ B theo cùng giao diện.
- Web Speech API nhận giọng, một AI chữ có gói miễn phí (đề xuất và dẫn link hạn mức), speechSynthesis đọc.
- Nêu rõ trình duyệt nào không hỗ trợ và xử lý ra sao.
- Chế độ Tự động: lỗi hết hạn mức hoặc mất kết nối ở A thì chuyển sang B, giữ nguyên bộ nhớ và vài lượt gần nhất. Tutor báo bằng một câu ngắn.
- Không được chuyển qua lại liên tục.
```

**Đạt khi:** giả lập lỗi 429 thì chuyển được; Tutor vẫn biết đang nói chuyện gì.

## Bước 6: Đưa lên GitHub và cho cả nhà dùng

```text
Bước 6. Chuẩn bị phát hành nội bộ.
- Hướng dẫn bật GitHub Pages, viết README tiếng Việt cho người không rành kỹ thuật.
- Rà soát: không có key trong repo và lịch sử commit; nội dung do AI trả về không được chèn bằng innerHTML.
- Lưu ý rằng link GitHub Pages ai có cũng mở được.
- Đề xuất (chưa code) cách dùng Cloudflare Worker giữ key và đồng bộ hồ sơ.
```

**Đạt khi:** một người trong nhà tự cài key và nói chuyện được mà không cần bạn chỉ.

## Gửi cho Claude đánh giá

Chỉ cần ghi số bước rồi dán câu trả lời hoặc code của AI kia. Nếu chạy thử bị lỗi, thêm một câu mô tả hoặc dán dòng lỗi (nhớ xóa API key).

Claude sẽ trả lời ngắn: đạt hay chưa, và nếu chưa thì đưa sẵn một prompt sửa lỗi để bạn dán cho AI kia.
