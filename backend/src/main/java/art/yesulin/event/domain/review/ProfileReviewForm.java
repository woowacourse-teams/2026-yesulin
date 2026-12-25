package art.yesulin.event.domain.review;

import static art.yesulin.event.domain.EventErrorCode.INVALID_INPUT;

import art.yesulin.event.domain.registration.EventRegistration;
import art.yesulin.global.exception.BusinessException;
import java.time.LocalDate;
import java.util.regex.Pattern;

public record ProfileReviewForm(
        String uploadKey, String name, String phone, String email, Consent consent, boolean improvementAgreed
) {

    public static final String NOTICE_VERSION = "profile-review-v2";
    public static final int MAX_TRANSFER_DETAIL = 512;
    private static final LocalDate LATEST_END = LocalDate.of(9998, 12, 30);
    private static final Pattern PHONE = Pattern.compile("01[016789]-\\d{3,4}-\\d{4}");
    private static final Pattern EMAIL = Pattern.compile("[^\\s@]+@[^\\s@.]+(?:\\.[^\\s@.]+)+");

    public ProfileReviewForm {
        if (consent == null) {
            throw new BusinessException(INVALID_INPUT, "필수 동의를 확인해 주세요.");
        }
        uploadKey = required(uploadKey, 36);
        name = required(name, 50);
        phone = mobile(required(phone, 20));
        email = required(email, 254);
        if (!EMAIL.matcher(email).matches()) {
            throw new BusinessException(INVALID_INPUT, "이메일 주소를 확인해 주세요.");
        }
    }

    public record Consent(
            String noticeVersion, LocalDate noticeEndsOn, boolean privacyAgreed, boolean aiReviewAgreed,
            boolean overseasTransferAgreed, String transferCountries, String transferRetention
    ) {
        public Consent {
            requireNotice(noticeVersion, noticeEndsOn, transferCountries, transferRetention);
            if (!privacyAgreed || !aiReviewAgreed || !overseasTransferAgreed) {
                throw new BusinessException(INVALID_INPUT, "최신 개인정보 수집·이용, AI 점검, 국외 이전 안내에 각각 동의해 주세요.");
            }
        }

        public LocalDate lastRetentionDay() {
            return noticeEndsOn.plusDays(30);
        }
    }

    private static void requireNotice(String version, LocalDate endsOn, String countries, String retention) {
        if (!NOTICE_VERSION.equals(version) || !supportsEnd(endsOn)
                || !validTransferText(countries) || !validTransferText(retention)) {
            throw new BusinessException(INVALID_INPUT, "최신 개인정보 수집·이용, AI 점검, 국외 이전 안내를 확인해 주세요.");
        }
    }

    public static boolean supportsEnd(LocalDate date) {
        return date != null && !date.isAfter(LATEST_END);
    }

    public static boolean validTransferText(String text) {
        return validText(text, MAX_TRANSFER_DETAIL);
    }

    private static boolean validText(String text, int maxLength) {
        return text != null && !text.isBlank() && text.length() <= maxLength
                && text.chars().noneMatch(Character::isISOControl);
    }

    private static String required(String text, int limit) {
        if (!validText(text, limit)) {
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
