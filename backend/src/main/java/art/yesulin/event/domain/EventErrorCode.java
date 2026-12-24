package art.yesulin.event.domain;

import art.yesulin.global.exception.ErrorCode;
import art.yesulin.global.exception.ErrorType;

public enum EventErrorCode implements ErrorCode {

    INVALID_INPUT("EVENT_INVALID_INPUT", ErrorType.BAD_REQUEST),
    CHANGED("EVENT_CHANGED", ErrorType.CONFLICT),
    MEMBER_CHANGED("EVENT_MEMBER_CHANGED", ErrorType.CONFLICT),
    PDF_UPLOAD_LIMIT("EVENT_PDF_UPLOAD_LIMIT", ErrorType.TOO_MANY_REQUESTS),
    PDF_UNAVAILABLE("EVENT_PDF_UNAVAILABLE", ErrorType.BAD_GATEWAY),
    PHOTO_UNAVAILABLE("EVENT_PHOTO_UNAVAILABLE", ErrorType.BAD_GATEWAY),
    NOT_FOUND("EVENT_NOT_FOUND", ErrorType.NOT_FOUND),
    REGISTRATION_CLOSED("EVENT_REGISTRATION_CLOSED", ErrorType.CONFLICT),
    REGISTRATION_DUPLICATE("EVENT_REGISTRATION_DUPLICATE", ErrorType.CONFLICT),
    REGISTRATION_REQUEST_MISMATCH("EVENT_REGISTRATION_REQUEST_MISMATCH", ErrorType.CONFLICT),
    REGISTRATION_SAVE_FAILED("EVENT_REGISTRATION_SAVE_FAILED", ErrorType.INTERNAL_SERVER_ERROR),
    BUSINESS_CARD_CLOSED("EVENT_BUSINESS_CARD_CLOSED", ErrorType.CONFLICT),
    REGISTRATION_NOT_FOUND("EVENT_REGISTRATION_NOT_FOUND", ErrorType.NOT_FOUND);

    private final String code;
    private final ErrorType type;

    EventErrorCode(String code, ErrorType type) {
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
