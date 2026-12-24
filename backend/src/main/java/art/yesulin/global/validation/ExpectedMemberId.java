package art.yesulin.global.validation;

import java.util.regex.Pattern;

public final class ExpectedMemberId {

    private static final Pattern MEMBER_ID = Pattern.compile("[1-9][0-9]{0,18}");

    private ExpectedMemberId() {
    }

    public static boolean matches(long sessionMemberId, String value) {
        if (value == null || !MEMBER_ID.matcher(value).matches()) {
            throw new IllegalArgumentException("신청자 회원 번호를 확인해 주세요.");
        }
        try {
            return sessionMemberId == Long.parseLong(value);
        } catch (NumberFormatException exception) {
            throw new IllegalArgumentException("신청자 회원 번호를 확인해 주세요.");
        }
    }
}
