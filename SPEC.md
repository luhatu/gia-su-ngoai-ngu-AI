# Bộ prompt xây Gia sư ngoại ngữ AI (v3)

Cập nhật ngày 29/12/2026 · Tên app: **Gia sư ngoại ngữ AI**

## Cách dùng

1. Tạo một repo GitHub và lưu **Prompt 0** thành file `SPEC.md`.
2. Mỗi lần chỉ giao **một bước**. Nếu mở cuộc chat mới với AI kia, dán lại `SPEC.md` và code hiện có.
3. Tự chạy thử theo phần “Đạt khi”.
4. Copy câu trả lời hoặc code của AI kia để kiểm tra lại. Đạt rồi mới sang bước sau.

**Lưu ý trước khi bắt đầu:**
- [Điều khoản Gemini API](https://ai.google.dev/gemini-api/terms-archive/terms_05_02_24?authuser=0) (đối chiếu bản hiện hành) yêu cầu người dùng từ 18 tuổi, và app không được hướng tới hoặc dễ được người dưới 18 tuổi truy cập. Bộ prompt giả định **chỉ người lớn dùng**.
- Ở gói miễn phí, Google khuyên không gửi thông tin nhạy cảm hay cá nhân vì dữ liệu có thể được xem xét ẩn danh. **Cả nhà cần biết và đồng ý trước khi dùng**, và chỉ nhớ những chuyện đời thường vô hại.
- **Riêng với iPhone/iPad (Safari):** app đã thêm vào màn hình chính thường có **bộ nhớ riêng tách khỏi Safari**, nên key và hồ sơ nhập trong Safari có thể không theo sang. Hãy **thêm vào màn hình chính TRƯỚC**, rồi mới nhập key và tạo hồ sơ bên trong app đó. Nhắc người nhà xuất file sao lưu định kỳ.

---

## Prompt 0: Bối cảnh chung (`SPEC.md`)

```text
Bạn là kỹ sư frontend giúp tôi xây "Gia sư ngoại ngữ AI" luyện nói tiếng Anh cho vài người lớn trong gia đình (người Việt). Không phát hành công khai. Chi phí mục tiêu: 0 đồng.

SẢN PHẨM
- Cảm giác như hai người bạn nói chuyện, không phải lớp học.
- Màn hình chính tối giản: chỉ có nhân vật Tutor, nút Settings, và tối đa 1-2 thao tác cứu hộ mềm không gây áp lực (tắt mic, phụ đề tạm / nói chậm). Không bảng điểm, không báo cáo lỗi cho người học.
- Có nút "Thêm vào màn hình chính" (Add to Home Screen) trong Settings kèm manifest.json. Trên iOS: hướng dẫn cài vào màn hình chính TRƯỚC khi nhập key và tạo hồ sơ (vì app standalone có bộ nhớ riêng với Safari), đồng thời nhắc xuất file sao lưu định kỳ.
- Điều khiển bằng lời: nói lại, nói chậm, giải thích bằng tiếng Việt, cho xem chữ.
- Sửa lỗi: mặc định nhắc lại đúng một cách tự nhiên trong câu đáp. Chỉ giải thích khi lỗi gây hiểu sai, lặp nhiều lần, hoặc người học hỏi. Không chắc nghe đúng thì không sửa. Nhắc nói lại tối đa 2-3 lần rồi bỏ qua.
- Khi người học ngừng giữa câu hoặc chêm tiếng Việt: gợi ý đúng 1 cụm tự nhiên rồi để họ nói tiếp, không giành nói hết câu.
- Ước lượng trình độ ngầm, không nói tới "test".
- Giới hạn dữ liệu cá nhân: không ghi nhớ sức khỏe, tài chính, mật khẩu, địa chỉ; chỉ nhớ chuyện đời thường vô hại sau khi người dùng đã biết và đồng ý.

KỸ THUẬT
- HTML, CSS, JavaScript thuần (ES modules), không bước build, chạy trên GitHub Pages.
- Ưu tiên điện thoại (Chrome Android, Safari iOS).
- Ba chế độ đổi được:
  - A = Gemini Live (mặc định). Khả năng nghe ra lỗi phát âm/nuốt âm cuối là GIẢ THUYẾT cần kiểm chứng ở Bước 1, không mặc định khẳng định.
  - B = Web Speech API + AI chữ miễn phí + speechSynthesis. App không lưu file âm thanh, nhưng phải ghi rõ cho người dùng biết trình duyệt có thể gửi âm thanh lên máy chủ của Google hoặc Apple để nhận dạng.
  - C = Groq (Whisper + AI chữ), chỉ làm khi tôi yêu cầu.
- Mỗi chế độ là một adapter cùng giao diện: start(), stop(), sendText(), và các sự kiện onState, onUserText, onTutorText, onMemoryUpdate, onError. Âm thanh do adapter tự lo.
- Hồ sơ và bộ nhớ nằm ngoài adapter, lưu IndexedDB, mỗi người một hồ sơ.
- Lưu transcript liên tục vào IndexedDB trong phiên (phòng người nhà tắt ngang); tóm tắt khi Dừng hoặc ở lần mở sau, rồi XÓA transcript ngay sau khi tóm tắt xong.
- Khi tắt mic hoặc im lặng lâu: đóng kết nối gọn và nối lại khi người dùng chạm (tránh server tự ngắt sau ~120 giây không hoạt động).
- Bảo mật API key:
  - Bước 1–5: không ghi API key vào code hay repo; người dùng tự dán key trong Settings (lưu localStorage).
  - Bước 6 (khi cả nhà đã dùng ổn): hỗ trợ tùy chọn kết nối qua Cloudflare Worker miễn phí để giữ key tập trung và cấp ephemeral token nối vào BidiGenerateContentConstrained.

CÁCH LÀM VIỆC
- Chỉ làm đúng bước tôi giao, không làm trước bước sau.
- Trước khi viết code gọi API, đọc tài liệu chính thức hiện hành và đưa link. Không đoán tên model, endpoint, hạn mức. Không truy cập được thì nói rõ.
- Trả lời ngắn gọn. Không viết báo cáo, không tóm tắt lại yêu cầu, không chờ tôi duyệt kế hoạch (trừ khi bước đó yêu cầu).
- Trả về: nội dung đầy đủ của các file đã đổi, tối đa 3 dòng cách chạy thử, và điều chưa chắc (nếu có).
```

---

## Bước 1: Thử giọng nói trực tiếp

Mục tiêu là kiểm chứng rủi ro lớn nhất (bao gồm giả thuyết nghe ra lỗi phát âm/nuốt âm cuối) trước khi làm giao diện.

```text
Bước 1. Làm trang thử nghiệm Gemini Live API cho "Gia sư ngoại ngữ AI".
- Ô dán API key (lưu localStorage nếu chạy độc lập trên GitHub Pages; hoặc server proxy nếu chạy trên môi trường có backend secret), nút Bắt đầu, nút Dừng, nút Tắt mic, khung log.
- Model: gemini-4-live, gói miễn phí (xác nhận tài liệu chính thức endpoint v1beta BidiGenerateContent, hạn mức TPM/RPM, giới hạn thời lượng phiên).
- Định dạng âm thanh: raw PCM 16-bit little-endian; đầu vào 16kHz (audio/pcm;rate=16000), đầu ra 24kHz dùng AudioContext phát riêng. Không dùng field mediaChunks cũ (dùng audio trong realtimeInput).
- Thu mic bằng AudioWorklet, bật echoCancellation. Phát mượt bằng hàng đợi nextStartTime; dừng và xóa hàng đợi ngay khi người dùng ngắt lời.
- Xử lý iOS Safari: khi chuyển tab/khóa màn hình (visibilitychange) hoặc AudioContext bị treo không resume được thì hủy và tạo lại hoàn toàn MediaStream + AudioContext.
- Khi tắt mic hoặc im lặng lâu: đóng kết nối gọn (tránh ngắt đột ngột sau ~120s không hoạt động) và cho phép nối lại bằng một chạm.
- Hiện phụ đề hai phía trong log, kèm thời gian trễ mỗi lượt.
- Giải thích rõ rủi ro khi để key trong trình duyệt và lưu ý quyền riêng tư ở gói miễn phí.
Chưa làm nhân vật hay hồ sơ.
```

**Đạt khi:** nói chuyện được 5 phút trên điện thoại; ngắt lời được; không tự nghe tiếng loa của mình; khóa rồi mở lại màn hình không bị chết mic; lỗi key hoặc hết hạn mức hiện rõ.

**Tự thử thêm để kiểm chứng giả thuyết:** cố ý nuốt âm cuối (`/s/`, `/t/`, `/d/`), trộn Anh và Việt, ngừng lâu giữa câu. Ghi lại Tutor **thực sự** nghe ra hay bỏ qua.

---

## Bước 2: Tính cách Tutor

```text
Bước 2. Viết system instruction cho Tutor theo mục SẢN PHẨM trong SPEC, đặt trong file tutor-prompt.js riêng.
- Câu ngắn, mỗi lượt tối đa khoảng 2 câu và 1 câu hỏi.
- Tự chỉnh độ khó và tỷ lệ tiếng Việt theo người học.
- Có chỉ dẫn riêng khi người học ngập ngừng 2-3 giây hoặc chêm tiếng Việt: gợi ý đúng 1 cụm ngắn rồi chờ họ nói tiếp.
- Chỉ đưa quy tắc sửa lỗi phát âm nếu kết quả thử nghiệm Bước 1 chứng minh gemini-4-live thực sự nghe ra được.
- Kèm 10 tình huống kiểm thử: lỗi ngữ pháp nhẹ, lỗi gây hiểu sai, nuốt âm cuối (nếu Bước 1 đạt), đang kể chuyện buồn, bí từ chêm tiếng Việt, xin nói chậm, im lặng lâu, nghe không rõ, xin xem chữ, hỏi nghĩa một từ. Mỗi tình huống ghi câu nói thử và hành vi mong đợi.
```

**Đạt khi:** ít nhất 8/10 tình huống đúng; Tutor không giảng bài dài.

---

## Bước 3: Giao diện, nhân vật và “Thêm vào màn hình chính”

```text
Bước 3. Tách code thành adapter chế độ A và phần giao diện.
- Nhân vật SVG đơn giản với trạng thái: chờ, nghe, nghĩ, nói, lỗi. Miệng cử động theo âm lượng phát ra.
- Màn hình chính đúng SPEC (tối giản, có nút tắt mic và 1-2 nút cứu hộ mềm: nói chậm / bật phụ đề tạm).
- Settings chứa: API key (lưu localStorage), chọn chế độ, tắt/mở phụ đề, khung log debug (ẩn mặc định), và nút "Thêm vào màn hình chính" (Add to Home Screen).
- Tính năng "Thêm vào màn hình chính":
  - Thêm manifest.json (standalone, icon SVG/PNG đơn giản, theme_color phù hợp).
  - Chrome Android/Desktop: bắt sự kiện beforeinstallprompt để nút mở thẳng hộp thoại cài app.
  - Safari iOS: hiện hộp hướng dẫn 2 bước (bấm Chia sẻ → Thêm vào màn hình chính) và NHẮC RÕ: cài vào màn hình chính TRƯỚC rồi mới nhập key và tạo hồ sơ bên trong app đó (vì app standalone có bộ nhớ riêng với Safari).
  - Ẩn nút nếu app đã mở ở chế độ standalone.
- Khi tắt mic hoặc im lặng lâu: đóng kết nối gọn, nối lại khi người dùng chạm (tránh idle timeout ~120s).
- Kết nối liên tục 20 phút khi đang trò chuyện: xử lý giới hạn WebSocket (~10 phút, tín hiệu GoAway) và giới hạn phiên audio (~15 phút) bằng session resumption + context window compression.
```

**Đạt khi:** nhìn nhân vật là biết nó đang làm gì; cài được lên màn hình chính trên cả Android và iOS; dùng liên tục 20 phút không bị treo; tắt mic lâu rồi chạm lại vẫn nối tiếp gọn.

---

## Bước 4: Hồ sơ và trí nhớ an toàn

```text
Bước 4. Thêm hồ sơ gia đình và bộ nhớ (vẫn dùng API key dán trực tiếp).
- Mở app thì chọn avatar. Trước khi tạo hồ sơ đầu tiên, hiện 1 ghi chú đồng ý ngắn về quyền riêng tư ở gói miễn phí.
- Trước khi code, đề xuất lược đồ JSON có version, gồm: estimated_level, chuyện đời thường vô hại cần nhớ, điểm yếu (tag, retry_count, last_seen, unresolved). Tuyệt đối không ghi nhớ sức khỏe, tài chính, mật khẩu, địa chỉ.
- Chiến lược cập nhật bộ nhớ: không phụ thuộc vào nút Dừng và không ép gemini-4-live gọi tool liên tục giữa cuộc trò chuyện.
  - Lưu transcript liên tục vào IndexedDB sau mỗi lượt.
  - Tóm tắt bằng 1 request REST model text nhẹ/miễn phí (ví dụ gemini-helium) khi người dùng bấm Dừng HOẶC ở lần mở app kế tiếp nếu thấy còn transcript chưa tóm tắt.
  - Lọc bỏ dữ liệu nhạy cảm trước khi lưu bộ nhớ; kiểm tra schema JSON nghiêm ngặt; XÓA sạch transcript khỏi IndexedDB ngay sau khi tóm tắt xong.
- Đầu phiên chỉ nạp bản tóm tắt ngắn, không nạp toàn bộ lịch sử.
- Settings: xuất file sao lưu (kèm nhắc sao lưu định kỳ), nhập file, xem "Những chuyện đã kể" (thân thiện), xem bộ nhớ JSON thô (trong debug), xóa hồ sơ.
```

**Đạt khi:** tắt ngang app giữa chừng rồi mở lại vẫn tóm tắt được chuyện cũ và xóa transcript tạm; không lưu thông tin nhạy cảm; hai hồ sơ không lẫn nhau; xuất rồi nhập lại không mất dữ liệu.

---

## Bước 5: Chế độ B và tự chuyển

```text
Bước 5. Thêm adapter chế độ B theo cùng giao diện.
- Web Speech API (SpeechRecognition) nhận giọng, AI chữ miễn phí (đề xuất và dẫn link hạn mức), speechSynthesis đọc.
- Ghi rõ cho người dùng: "App không lưu file âm thanh, nhưng trình duyệt có thể gửi giọng nói lên máy chủ của Google hoặc Apple để nhận dạng."
- Bắt buộc kiểm thử iOS standalone: phải thử SpeechRecognition bên trong app màn hình chính trên máy iPhone thật. Nếu sau vài giây không trả kết quả (hoặc mic bật nhưng im lặng), báo rõ nguyên nhân và cho chuyển sang gõ chữ hoặc mở bằng Safari.
- Sau khi speechSynthesis đọc xong trên Safari iOS: áp dụng retry có độ trễ tăng dần (300ms → 1s → 2s) kèm nút chạm mic thủ công khi trình duyệt vẫn khóa.
- Do SpeechRecognition chỉ nhận 1 ngôn ngữ mỗi lượt: mặc định en-US và thêm nút gạt nhỏ EN / VI (chỉ hiện ở Chế độ B).
- Chế độ Tự động: lỗi hết hạn mức (429/1011) hoặc mất kết nối ở A thì chuyển sang B, giữ nguyên bộ nhớ và vài lượt gần nhất. Tutor báo bằng 1 câu ngắn và nói rõ Chế độ B chỉ đọc chữ. Có cooldown chống chuyển qua lại liên tục.
```

**Đạt khi:** giả lập lỗi 429 thì chuyển được sang B và giữ mạch nói chuyện; đổi `EN / VI` hoạt động tốt; trên iPhone (cả Safari lẫn app màn hình chính) nếu Web Speech không trả kết quả đều rơi về gõ chữ/mở Safari rõ ràng.

---

## Bước 6: Đưa lên GitHub Pages và thêm Cloudflare Worker cấp Ephemeral Token

Chỉ làm phần Cloudflare Worker sau khi cả nhà đã dùng thử Bước 1–5 thấy ổn.

```text
Bước 6. Chuẩn bị phát hành nội bộ trên GitHub Pages và thêm tùy chọn Cloudflare Worker giữ key.
- Hướng dẫn bật GitHub Pages, viết README tiếng Việt cho người không rành kỹ thuật (nhấn mạnh: cài "Thêm vào màn hình chính" TRƯỚC, sau đó mới nhập passcode/hồ sơ bên trong app đó; nhắc xuất file sao lưu định kỳ).
- Viết 1 Cloudflare Worker nhỏ (file riêng worker/index.js + hướng dẫn deploy miễn phí):
  - Giữ GEMINI_API_KEY trong Worker Secrets (không nằm trong repo hay trình duyệt).
  - Bảo vệ endpoint cấp token bằng: (1) passcode DÀI (so sánh constant-time, không hardcode trong repo), (2) giới hạn số lần thử (rate limit theo IP/thời gian, trả 429 nếu sai nhiều lần), (3) CORS đúng domain GitHub Pages (lưu ý rõ CORS không chặn được người cố ý gọi thẳng bằng curl/script).
  - Cấp ephemeral token ngắn hạn (đối chiếu tài liệu chính thức endpoint tạo auth_tokens hiện hành). Client nối WebSocket bằng ephemeral token vào đúng endpoint: wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=...
  - Âm thanh vẫn nối thẳng từ trình duyệt tới Google (không proxy audio qua Worker).
  - Nêu rõ hạn mức miễn phí Cloudflare Workers (100.000 request/ngày).
- Trong Settings của app: cho chọn 2 nguồn xác thực — (1) "Dùng server gia đình" (URL Worker + passcode) hoặc (2) "Tự dán API key" (dự phòng).
- Rà soát bảo mật: không có key/passcode trong repo và lịch sử commit; mọi nội dung AI trả về tuyệt đối không chèn bằng innerHTML.
- Lưu ý rằng link GitHub Pages ai có cũng mở được.
```

**Đạt khi:** người nhà cài app lên màn hình chính trước, nhập passcode dài 1 lần là nói chuyện được ngay; thử sai passcode liên tục bị chặn rate limit; ephemeral token kết nối thành công vào `BidiGenerateContentConstrained`; không thấy `GEMINI_API_KEY` trong code hay network trình duyệt.
