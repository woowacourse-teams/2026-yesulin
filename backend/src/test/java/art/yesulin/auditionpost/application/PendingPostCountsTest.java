package art.yesulin.auditionpost.application;

import static art.yesulin.auditionpost.domain.AuditionPostStatus.PUBLISHED;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import art.yesulin.auditionpost.domain.AuditionPostRepository;
import org.junit.jupiter.api.Test;

class PendingPostCountsTest {

    @Test
    void failedFlushRestoresBothDeltasAndPreservesIncrementsReceivedDuringWrite() {
        AuditionPostRepository posts = mock(AuditionPostRepository.class);
        PendingPostCounts counters = new PendingPostCounts(posts);
        long id = 1L;
        counters.addView(id, true);
        when(posts.addCounts(eq(id), anyLong(), anyLong(), eq(PUBLISHED))).thenAnswer(invocation -> {
            counters.addView(id, false);
            counters.addChatVisit(id);
            throw new IllegalStateException("DB unavailable");
        }).thenReturn(1);

        assertThat(counters.flush()).isZero();
        assertThat(counters.flush()).isOne();
        assertThat(counters.flush()).isZero();

        verify(posts).addCounts(id, 1L, 1L, PUBLISHED);
        verify(posts).addCounts(id, 2L, 2L, PUBLISHED);
    }
}
