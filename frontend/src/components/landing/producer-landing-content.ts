export const PRODUCER_KAKAO_CHAT_URL = "https://pf.kakao.com/_pbTBX/chat";

export const sampleApplicants = [
  { name: "김하린", role: "앨리스 역", credit: "연극 〈푸른 방〉 외 2편", photo: "/images/applicants/kim-harin-profile.png" },
  { name: "박도윤", role: "앙상블", credit: "뮤지컬 〈첫눈〉 외 3편", photo: "/images/applicants/park-doyun-profile.jpg" },
  { name: "이서연", role: "앨리스 역", credit: "연극 〈여름 정원〉 외 1편", photo: "/images/applicants/lee-seoyeon-profile.jpg" },
];

export const PRODUCER_STATS_AS_OF_DATE = "2026-12-27";
export const PRODUCER_STATS_PERIOD = { from: "2026-11-27", to: "2026-12-26" };

export const producerStats = [
  { value: 3000, unit: "명", period: "30일간", label: "활성 사용자" },
  { value: 13000, unit: "회", period: "30일간", label: "공고 상세 조회" },
  { value: 1000, unit: "명", period: "30일간", label: "오픈채팅 링크 유입" },
  { value: 330, unit: "건", period: "마감 포함", label: "공개 공고" },
];

export const betaIncludes = [
  "오디션 공고 게시",
  "배우 오픈채팅에 공고 공유",
  "PDF 지원서 검토와 심사 결과 기록",
  "합격자 명단 관리와 일정 배정",
];

export const producerFaqs = [
  {
    question: "가입하면 바로 공고를 올릴 수 있나요?",
    answer: "네. 기획사·제작사 계정을 만든 뒤 이메일로 받은 인증번호를 입력하면 공고를 올릴 수 있어요.",
  },
  {
    question: "메일로 받은 지원서도 심사할 수 있나요?",
    answer: "네. 예술in에 공고를 올리지 않아도 돼요. PDF 심사함을 만들고 메일로 받은 PDF 파일을 직접 올리면 원본을 보며 메모와 심사 결과를 남길 수 있어요.",
  },
  {
    question: "올린 PDF 지원서는 누가 볼 수 있나요?",
    answer: "심사함을 만든 기획사·제작사 계정에서만 지원서를 확인할 수 있어요.",
  },
  {
    question: "합격자에게 일정이 자동으로 전달되나요?",
    answer: "아니요. 심사함에서 합격자를 골라 날짜와 시간을 배정한 뒤, 각 배우에게는 담당자가 직접 안내해 주세요.",
  },
];
