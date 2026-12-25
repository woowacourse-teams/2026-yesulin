package art.yesulin.event.application.review;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import art.yesulin.event.domain.EventErrorCode;
import art.yesulin.global.exception.BusinessException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

class ProfileReviewApplicantTest {

    @Test
    void returnsSessionMemberOnlyWhenTheWriterMatches() {
        assertEquals(1, ProfileReviewApplicant.verifiedId(1, "1"));
        assertEquals(Long.MAX_VALUE, ProfileReviewApplicant.verifiedId(Long.MAX_VALUE, "9223372036854775807"));
    }

    @Test
    void rejectsAnotherSessionWithoutExposingEitherMemberId() {
        BusinessException error = assertThrows(BusinessException.class,
                () -> ProfileReviewApplicant.verifiedId(41, "52"));

        assertEquals(EventErrorCode.MEMBER_CHANGED, error.getErrorCode());
        assertEquals("로그인한 계정이 바뀌었습니다. 신청서를 다시 확인해 주세요.", error.getMessage());
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"0", "01", "+1", "-1", "1,1", "1.0", "0x1", "9223372036854775808", "10000000000000000000"})
    void rejectsMalformedWriterIds(String value) {
        IllegalArgumentException error = assertThrows(IllegalArgumentException.class,
                () -> ProfileReviewApplicant.verifiedId(1, value));

        assertEquals("신청자 회원 번호를 확인해 주세요.", error.getMessage());
    }
}
