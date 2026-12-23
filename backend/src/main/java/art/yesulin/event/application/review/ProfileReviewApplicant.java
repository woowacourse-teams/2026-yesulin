package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.MEMBER_CHANGED;

import art.yesulin.global.exception.BusinessException;
import java.util.regex.Pattern;

public final class ProfileReviewApplicant {

    private static final Pattern MEMBER_ID = Pattern.compile("[1-9][0-9]{0,18}");

    private ProfileReviewApplicant() {
    }

    public static long verifiedId(long sessionMemberId, String expectedMemberId) {
        if (sessionMemberId != parseId(expectedMemberId)) {
            throw new BusinessException(MEMBER_CHANGED, "로그인한 계정이 바뀌었습니다. 신청서를 다시 확인해 주세요.");
        }
        return sessionMemberId;
    }

    private static long parseId(String value) {
        if (value == null || !MEMBER_ID.matcher(value).matches()) {
            throw new IllegalArgumentException("신청자 회원 번호를 확인해 주세요.");
        }
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException exception) {
            throw new IllegalArgumentException("신청자 회원 번호를 확인해 주세요.");
        }
    }
}
