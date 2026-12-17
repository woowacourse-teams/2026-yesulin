package art.yesulin.auditionpost.application;

import java.time.LocalDate;
import java.util.List;

public record PublicAuditionPostRecommendations(
        List<Card> popular,
        List<Card> deadline,
        String category,
        boolean hasMoreDeadlinePosts
) {

    public record Card(long id, String category, String title, LocalDate deadline, String deadlineText,
                       String thumbnailUrl) {
    }
}
