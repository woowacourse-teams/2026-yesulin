package art.yesulin.event.application.review;

import static art.yesulin.event.domain.EventErrorCode.MEMBER_CHANGED;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.global.validation.ExpectedMemberId;

public final class ProfileReviewApplicant {

    private ProfileReviewApplicant() {
    }

    public static long verifiedId(long sessionMemberId, String expectedMemberId) {
        if (!ExpectedMemberId.matches(sessionMemberId, expectedMemberId)) {
            throw changed();
        }
        return sessionMemberId;
    }

    static BusinessException changed() {
        return new BusinessException(MEMBER_CHANGED, "로그인한 계정이 바뀌었습니다. 신청서를 다시 확인해 주세요.");
    }
}
