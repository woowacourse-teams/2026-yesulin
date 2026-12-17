package art.yesulin.auditionpost.application;

import static art.yesulin.auditionpost.domain.AuditionPostErrorCode.NOT_FOUND;
import static art.yesulin.auditionpost.domain.AuditionPostStatus.PUBLISHED;

import art.yesulin.auditionpost.application.PublicAuditionPostRecommendations.Card;
import art.yesulin.auditionpost.domain.AuditionPostRepository;
import art.yesulin.auditionpost.domain.AuditionPostRepository.RecommendationCard;
import art.yesulin.auditionpost.domain.AuditionPostRepository.RecommendationSource;
import art.yesulin.file.application.thumbnail.PosterThumbnails;
import art.yesulin.global.exception.BusinessException;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Stream;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class AuditionPostRecommendationService {

    private static final int DEADLINE_LIMIT = 3;
    private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");

    private final AuditionPostRepository repository;
    private final PosterThumbnails thumbnails;
    private final Clock clock;

    @Transactional(readOnly = true)
    public PublicAuditionPostRecommendations find(long postId) {
        RecommendationSource source = repository.findRecommendationSource(postId, PUBLISHED)
                .orElseThrow(() -> new BusinessException(NOT_FOUND, "공고를 찾을 수 없습니다."));
        LocalDate today = LocalDate.now(clock.withZone(KOREA));
        String category = preferredCategory(source, today);
        List<RecommendationCard> popular = repository.findPopularRecommendations(postId, today, category);
        Slice<RecommendationCard> deadline = repository.findDeadlineRecommendations(
                excludedIds(postId, popular), today, PageRequest.of(0, DEADLINE_LIMIT));
        Function<String, String> urls = thumbnails.publicUrls(imageKeys(popular, deadline.getContent()));
        return new PublicAuditionPostRecommendations(cards(popular, urls), cards(deadline.getContent(), urls),
                availableCategory(category, popular), deadline.hasNext());
    }

    private String preferredCategory(RecommendationSource source, LocalDate today) {
        if (source.getDeadline() != null && source.getDeadline().isBefore(today)) {
            return source.getCategory();
        }
        return null;
    }

    private String availableCategory(String category, List<RecommendationCard> popular) {
        if (category != null && popular.stream().anyMatch(card -> category.equals(card.getCategory()))) {
            return category;
        }
        return null;
    }

    private List<Long> excludedIds(long postId, List<RecommendationCard> popular) {
        return Stream.concat(Stream.of(postId), popular.stream().map(RecommendationCard::getId)).toList();
    }

    private List<String> imageKeys(List<RecommendationCard> popular, List<RecommendationCard> deadline) {
        return Stream.concat(popular.stream(), deadline.stream()).map(RecommendationCard::getImageKey)
                .filter(Objects::nonNull).distinct().toList();
    }

    private List<Card> cards(List<RecommendationCard> rows, Function<String, String> urls) {
        return rows.stream().map(row -> new Card(row.getId(), row.getCategory(), row.getTitle(),
                row.getDeadline(), row.getDeadlineText(), thumbnailUrl(row, urls))).toList();
    }

    private String thumbnailUrl(RecommendationCard row, Function<String, String> urls) {
        if (row.getImageKey() == null) {
            return null;
        }
        return urls.apply(row.getImageKey());
    }
}
