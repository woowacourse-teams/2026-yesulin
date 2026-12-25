package art.yesulin.auth.application;

import art.yesulin.auth.domain.member.Member;
import art.yesulin.auth.domain.member.MemberStatus;
import art.yesulin.auth.domain.member.MemberType;
import art.yesulin.global.exception.BusinessException;
import art.yesulin.global.validation.ExpectedMemberId;

public record MemberPrincipal(long memberId, MemberType role, MemberStatus status) {

    public static final String SESSION_ATTRIBUTE = "memberPrincipal";

    public MemberPrincipal {
        if (memberId < 1) {
            throw new IllegalArgumentException("회원 ID는 1 이상이어야 합니다.");
        }
    }

    public static MemberPrincipal from(Member member) {
        return new MemberPrincipal(member.getId(), member.getType(), member.getStatus());
    }

    public void requireExpectedMember(String expectedMemberId) {
        if (!ExpectedMemberId.matches(memberId, expectedMemberId)) {
            throw new BusinessException(AuthErrorCode.MEMBER_CHANGED, "로그인한 계정이 바뀌었습니다. 계정을 다시 확인해 주세요.");
        }
    }
}
