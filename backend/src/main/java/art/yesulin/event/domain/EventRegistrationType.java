package art.yesulin.event.domain;

public enum EventRegistrationType {
    EXTERNAL,
    GENERAL,
    PROFILE_REVIEW;

    public static EventRegistrationType fromLegacy(boolean enabled) {
        if (enabled) {
            return GENERAL;
        }
        return EXTERNAL;
    }

    public boolean switchesReviewMode(EventRegistrationType next) {
        return (this == PROFILE_REVIEW) != (next == PROFILE_REVIEW);
    }

    EventRegistrationType storedType() {
        if (this == PROFILE_REVIEW) {
            return this;
        }
        return null;
    }

    public boolean usesForm() {
        return this != EXTERNAL;
    }
}
