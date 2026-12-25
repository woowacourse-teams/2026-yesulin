package art.yesulin.auth.application;

import static art.yesulin.auth.domain.member.MemberStatus.ACTIVE;
import static art.yesulin.auth.domain.member.MemberType.APPLICANT;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import art.yesulin.global.exception.BusinessException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EmptySource;
import org.junit.jupiter.params.provider.ValueSource;

class MemberPrincipalTest {

    private final MemberPrincipal member = new MemberPrincipal(42, APPLICANT, ACTIVE);

    @Test
    void acceptsMatchingProfileOwner() {
        assertDoesNotThrow(() -> member.requireExpectedMember("42"));
    }

    @Test
    void rejectsAnotherProfileOwnerWithoutDisclosingMemberNumbers() {
        BusinessException error = assertThrows(BusinessException.class, () -> member.requireExpectedMember("43"));

        assertEquals(AuthErrorCode.MEMBER_CHANGED, error.getErrorCode());
        assertEquals("로그인한 계정이 바뀌었습니다. 계정을 다시 확인해 주세요.", error.getMessage());
    }

    @ParameterizedTest
    @EmptySource
    @ValueSource(strings = {"0", "042", "+42", "-42", "42,42", "9223372036854775808"})
    void rejectsMalformedMemberNumbers(String value) {
        assertThrows(IllegalArgumentException.class, () -> member.requireExpectedMember(value));
    }
}
