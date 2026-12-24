package art.yesulin.auth.application;

import art.yesulin.global.exception.ErrorCode;
import art.yesulin.global.exception.ErrorType;

public enum AuthErrorCode implements ErrorCode {

    UNAUTHENTICATED("AUTH_UNAUTHENTICATED", ErrorType.UNAUTHORIZED),
    MEMBER_CHANGED("AUTH_MEMBER_CHANGED", ErrorType.CONFLICT),
    INVALID_CREDENTIALS("AUTH_INVALID_CREDENTIALS", ErrorType.UNAUTHORIZED),
    INVALID_EMAIL_VERIFICATION("AUTH_INVALID_EMAIL_VERIFICATION", ErrorType.BAD_REQUEST),
    EXPIRED_EMAIL_VERIFICATION("AUTH_EXPIRED_EMAIL_VERIFICATION", ErrorType.BAD_REQUEST),
    EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED("AUTH_EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED", ErrorType.CONFLICT),
    EMAIL_VERIFICATION_RESEND_TOO_SOON("AUTH_EMAIL_VERIFICATION_RESEND_TOO_SOON", ErrorType.CONFLICT),
    EMAIL_VERIFICATION_DELIVERY_FAILED("AUTH_EMAIL_VERIFICATION_DELIVERY_FAILED", ErrorType.BAD_GATEWAY),
    INVALID_PASSWORD_RESET("AUTH_INVALID_PASSWORD_RESET", ErrorType.BAD_REQUEST),
    EXPIRED_PASSWORD_RESET("AUTH_EXPIRED_PASSWORD_RESET", ErrorType.BAD_REQUEST),
    FORBIDDEN("AUTH_FORBIDDEN", ErrorType.FORBIDDEN),
    INACTIVE_MEMBER("AUTH_INACTIVE_MEMBER", ErrorType.FORBIDDEN);

    private final String code;
    private final ErrorType type;

    AuthErrorCode(String code, ErrorType type) {
        this.code = code;
        this.type = type;
    }

    @Override
    public String code() {
        return code;
    }

    @Override
    public ErrorType type() {
        return type;
    }
}
