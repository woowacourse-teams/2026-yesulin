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

    public boolean usesForm() {
        return this != EXTERNAL;
    }
}
