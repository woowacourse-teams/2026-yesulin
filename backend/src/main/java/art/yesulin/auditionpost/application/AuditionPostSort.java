package art.yesulin.auditionpost.application;

public enum AuditionPostSort {
    LATEST,
    DEADLINE,
    POPULAR;

    public static AuditionPostSort from(String value) {
        if ("latest".equals(value)) {
            return LATEST;
        }
        if ("deadline".equals(value)) {
            return DEADLINE;
        }
        if ("popular".equals(value)) {
            return POPULAR;
        }
        throw new IllegalArgumentException("공고 정렬은 latest, deadline, popular 중 하나여야 합니다.");
    }
}
