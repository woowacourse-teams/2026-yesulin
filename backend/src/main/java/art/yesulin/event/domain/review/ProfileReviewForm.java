package art.yesulin.event.domain.review;

import static art.yesulin.event.domain.EventErrorCode.INVALID_INPUT;

import art.yesulin.event.domain.registration.EventRegistration;
import art.yesulin.global.exception.BusinessException;
import java.util.regex.Pattern;

public record ProfileReviewForm(
        String uploadKey, String name, String phone, String email,
        String noticeVersion, boolean privacyAgreed, boolean aiReviewAgreed
) {

    public static final String NOTICE_VERSION = "profile-review-v1";
    private static final Pattern PHONE = Pattern.compile("01[016789]-\\d{3,4}-\\d{4}");
    private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@.]+(?:\\.[^\\s@.]+)+");

    public ProfileReviewForm {
        if (!privacyAgreed || !aiReviewAgreed || !NOTICE_VERSION.equals(noticeVersion)) {
            throw new BusinessException(INVALID_INPUT, "최신 개인정보 수집과 AI 점검 안내에 각각 동의해 주세요.");
        }
        uploadKey = required(uploadKey, 36);
        name = required(name, 50);
        phone = mobile(required(phone, 20));
        email = required(email, 254);
        if (!EMAIL.matcher(email).matches()) {
            throw new BusinessException(INVALID_INPUT, "이메일 주소를 확인해 주세요.");
        }
    }

    private static String required(String text, int limit) {
        if (text == null || text.isBlank() || text.length() > limit || text.chars().anyMatch(Character::isISOControl)) {
            throw new BusinessException(INVALID_INPUT, "신청 정보를 확인해 주세요.");
        }
        return text.strip();
    }

    private static String mobile(String text) {
        String normalized = EventRegistration.normalizePhone(text);
        if (!text.matches("[0-9 -]+") || !PHONE.matcher(normalized).matches()) {
            throw new BusinessException(INVALID_INPUT, "휴대폰 번호를 확인해 주세요.");
        }
        return normalized;
    }
}
