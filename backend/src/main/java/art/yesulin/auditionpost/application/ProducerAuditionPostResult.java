package art.yesulin.auditionpost.application;

import art.yesulin.auditionpost.domain.AuditionPost;
import art.yesulin.auditionpost.domain.AuditionPostContent;
import art.yesulin.auditionpost.domain.AuditionPostStatus;
import art.yesulin.auditionpost.domain.alertchat.AlertChatMembers;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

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
            AuditionPost post, LocalDate today, ZoneId zone, AlertChatMembers members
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
                members.at(postedAt),
                post.getCreatedAt(),
                post.getUpdatedAt()
        );
    }
}
