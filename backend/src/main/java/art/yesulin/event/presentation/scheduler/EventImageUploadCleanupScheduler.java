package art.yesulin.event.presentation.scheduler;

import art.yesulin.event.application.image.EventImageService;
import art.yesulin.event.application.registration.EventRegistrationService;
import art.yesulin.event.application.review.ProfileReviewCleanup;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Slf4j
@Component
@RequiredArgsConstructor
public class EventImageUploadCleanupScheduler {

    private final EventImageService imageService;
    private final EventRegistrationService registrationService;
    private final ProfileReviewCleanup reviewCleanup;

    @Scheduled(fixedDelayString = "PT15M", initialDelayString = "PT15M")
    public void deleteExpiredReviewPdfs() {
        reviewCleanup.sweep();
    }

    @Scheduled(cron = "0 50 4 * * *", zone = "Asia/Seoul")
    public void deleteUnclaimedUploads() {
        try {
            int deleted = imageService.deleteUnclaimed();
            if (deleted > 0) {
                log.info("확정하지 않은 이벤트 이미지 업로드 {}개를 지움", deleted);
            }
        } catch (RuntimeException exception) {
            log.error("이벤트 이미지 업로드 정리 중 예외 발생", exception);
        }
    }

    @Scheduled(cron = "0 55 4 * * *", zone = "Asia/Seoul")
    public void deleteUnclaimedRegistrationPhotos() {
        try {
            int deleted = registrationService.deleteUnclaimedPhotos();
            if (deleted > 0) {
                log.info("참가 신청 사진 삭제 대기·만료 건 {}개를 정리함", deleted);
            }
        } catch (RuntimeException exception) {
            log.error("참가 신청 사진 업로드 정리 중 예외 발생", exception);
        }
    }
}
