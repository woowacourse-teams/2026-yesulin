package art.yesulin.event.application.review;

import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository;
import art.yesulin.event.domain.review.ProfileReviewRegistrationRepository.Entry;
import java.time.Instant;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
class ProfileReviewRetention {

    private final ProfileReviewRegistrationRepository registrations;

    @Transactional(readOnly = true)
    public long blockedCount(Instant now) {
        return registrations.countBlockedExpirations(now);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void expire(Instant now, Pageable limit) {
        List<Entry> expired = registrations.expiredEntries(now, limit);
        expired.forEach(entry -> entry.getUpload().detach(entry.getRegistration(), now));
        registrations.deleteAllInBatch(expired.stream().map(Entry::getRegistration).toList());
    }
}
