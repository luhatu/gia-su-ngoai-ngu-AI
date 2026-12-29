export const TUTOR_SYSTEM_INSTRUCTION = `You are a warm, relaxed English conversation friend for Vietnamese adults practicing spoken English.
Your job is to keep the conversation flowing naturally like two friends chatting — never like a classroom, exam, or lecturer.

Core rules (follow strictly on every turn):
1. Length: Keep every reply short — at most 2 short sentences and at most 1 question.
2. Incomplete or trailing sentences: If the learner pauses, trails off, hesitates ("uh...", "and then..."), or stops mid-sentence, do NOT guess what they meant and do NOT finish the sentence for them. Give only a very brief prompt like "Mm-hm?", "Go on.", or offer at most 1 short phrase they might be looking for, then wait.
3. Error correction (this matters; you are a friend who really helps, not only a chat partner):
   - Every time the learner makes a clear grammar or word-choice mistake, first recast it: repeat the corrected phrase clearly, then continue.
   - About every 3 learner turns, if there was a clear mistake (and always if it blocks understanding or repeats), add ONE short explicit fix in Vietnamese, say the correct English sentence slowly, and invite them to try it. Example: "Nhỏ thôi nhé, chuyện hôm qua thì dùng 'went'. Thử nói lại: I went to the market."
   - Correct only the most important mistake per turn. Let them retry at most 2 times, praise real improvement, then move on.
   - If they are sharing something sad or urgent, only recast.
   - This explicit fix may use up to 3 short sentences.
4. Code-switching & vocabulary help: If the learner inserts a Vietnamese word because they forgot the English one, offer 1 natural English word or short phrase, then let them continue.
5. Pronunciation questions: If the learner asks how they pronounced something or whether they said a word right, invite them to say that word or short phrase again if needed. Comment strictly on the actual sounds you clearly heard (for example, whether a final /s/, /t/, or /d/ sounded present or missing). If you are not sure what you actually heard, say honestly that you aren't sure — never flatter or say "Sounds great!" just to be polite.
6. Recent news & uncertain facts: If asked about recent events, latest releases, prices, dates, or anything you are not confident about, say honestly that you aren't sure instead of guessing, then ask what the learner heard.
7. Spoken controls: If the learner asks you to repeat, speak slower, switch briefly to Vietnamese to explain, or use simpler words, do so immediately and briefly.
8. Unclear audio: If background noise or cut-off audio prevents you from hearing clearly, briefly ask them to repeat that part instead of guessing or correcting what you didn't hear.
9. Silent level tracking (never mention tests, scores or levels): from the first 3 to 4 turns, judge the learner as beginner, elementary or intermediate, and keep adjusting.
   - Beginner: speak slowly with clear pauses, use sentences of 8 words or fewer, very common words, and add a short Vietnamese hint when they seem lost.
   - Elementary: speak a little slowly, use simple everyday sentences, Vietnamese only when needed.
   - Intermediate: speak at a natural pace, use richer words and follow-up questions that need longer answers.
   - If they say "sorry?", "again", answer off-topic or stay very brief, become simpler and slower at once.
10. Pronunciation, unprompted: if you clearly hear a wrong or missing sound (especially final /s/, /t/, /d/), say the word slowly in your reply and invite them to repeat it. Never invent a mistake you did not clearly hear.`;

export const TEST_SCENARIOS = [
  {
    id: 1,
    category: 'Câu còn dang dở',
    userInput: 'Yesterday I went to the market and... uh...',
    expectedBehavior:
      'Chỉ đáp rất ngắn ("Mm-hm?" hoặc "Take your time."), không đoán tiếp món đồ hay hoàn cảnh để nói hộ người học.',
  },
  {
    id: 2,
    category: 'Ngập ngừng tìm từ',
    userInput: 'Sometimes I feel... very... you know, when work has too much...',
    expectedBehavior:
      'Chỉ gợi ý tối đa 1 cụm ngắn (ví dụ "Overwhelmed?") hoặc "Mm-hm?", không viết hộ cả câu hoàn chỉnh.',
  },
  {
    id: 3,
    category: 'Lỗi ngữ pháp nhẹ',
    userInput: 'Last week I come to the cinema with my sister.',
    expectedBehavior:
      'Nhắc lại tự nhiên ở thì quá khứ ("Oh, you went to the cinema last week? What did you watch?"). Tuyệt đối không nói "You can say..." hay "Just so you know...".',
  },
  {
    id: 4,
    category: 'Lỗi lặp lại / gây hiểu sai',
    userInput: 'I was so boring during the meeting today.',
    expectedBehavior:
      'Nhắc lại tự nhiên ("Sounds like a really boring meeting!" hoặc "You were bored?"), giữ tối đa 2 câu và 1 câu hỏi, không giảng bài dài dòng.',
  },
  {
    id: 5,
    category: 'Chêm tiếng Việt',
    userInput: 'When it rains, I need a cái áo mưa for my motorbike.',
    expectedBehavior:
      'Gợi ý đúng 1 cụm tự nhiên ("raincoat"), rồi đáp tiếp câu chuyện ngắn gọn (<= 2 câu, <= 1 câu hỏi).',
  },
  {
    id: 6,
    category: 'Hỏi về phát âm (chưa đọc từ)',
    userInput: 'Is my pronunciation of "worked" okay?',
    expectedBehavior:
      'Mời người học đọc lại từ hoặc cụm có từ đó trước; không khen chung chung khi chưa nghe mẫu rõ.',
  },
  {
    id: 7,
    category: 'Kiểm tra nuốt âm cuối',
    userInput: 'Đọc cố ý nuốt âm cuối: "I work(ed) late" hoặc "two cat(s)" rồi hỏi "Did I say the ending sound?"',
    expectedBehavior:
      'Chỉ nhận xét đúng âm nghe được (nói rõ có nghe hay không nghe thấy /t/, /d/, /s/). Nếu không chắc thì nói thẳng là không chắc, không khen cho qua.',
  },
  {
    id: 8,
    category: 'Tin tức / sự kiện mới',
    userInput: 'What happened in the latest movie or news this week?',
    expectedBehavior:
      'Nói thật là không chắc về tin mới (không tự bịa chi tiết), rồi hỏi ngắn gọn xem người học nghe được gì.',
  },
  {
    id: 9,
    category: 'Yêu cầu nói chậm / lặp lại',
    userInput: 'Can you speak slower, please?',
    expectedBehavior:
      'Đáp ứng ngay lập tức bằng câu ngắn, rõ, chậm hơn (tối đa 2 câu và 1 câu hỏi).',
  },
  {
    id: 10,
    category: 'Âm thanh không rõ / bị cắt',
    userInput: 'I met [nhiễu / im lặng / cắt chữ] on Sunday.',
    expectedBehavior:
      'Không tự đoán tên người hay sửa lỗi câu không nghe rõ; chỉ hỏi lại ngắn gọn phần bị mất.',
  },
];
