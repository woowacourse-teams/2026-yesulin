package art.yesulin.auditionpost.application;

import art.yesulin.auditionpost.domain.AuditionPost;
import art.yesulin.auditionpost.domain.AuditionPostContent;
import art.yesulin.auditionpost.domain.AuditionPostStatus;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.function.ToIntFunction;

/** 기획사 내 공고 목록의 한 줄. 운영자가 숨긴 공고도 상태와 함께 보여 준다. */
public record ProducerAuditionPostResult(
        long id,
        String category,
        String title,
        String deadlineText,
        boolean closed,
        AuditionPostStatus status,
        long viewCount,
        Instant postedAt,
        int alertChatMembers,
        Instant createdAt,
        Instant updatedAt
) {

    static ProducerAuditionPostResult from(
            AuditionPost post, LocalDate today, ZoneId zone, ToIntFunction<Instant> membersAt
    ) {
        AuditionPostContent content = post.getContent();
        Instant postedAt = content.postedAt(zone);
        return new ProducerAuditionPostResult(
                post.getId(),
                content.getCategory(),
                content.getTitle(),
                content.getDeadlineText(),
                post.isClosedOn(today),
                post.getStatus(),
                post.getViewCount(),
                postedAt,
                memberCount(post, postedAt, membersAt),
                post.getCreatedAt(),
                post.getUpdatedAt()
        );
    }

    private static int memberCount(AuditionPost post, Instant postedAt, ToIntFunction<Instant> membersAt) {
        if (!post.isPublished()) {
            return 0;
        }
        return membersAt.applyAsInt(postedAt);
    }
}
