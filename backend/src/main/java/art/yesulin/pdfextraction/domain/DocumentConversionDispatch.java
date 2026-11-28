package art.yesulin.pdfextraction.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "document_conversion_outbox")
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class DocumentConversionDispatch {

    @Id
    @Column(length = 36)
    private String jobId;

    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    private Instant nextAttemptAt;

    @Column(length = 36)
    private String claimToken;

    private Instant sentAt;
}
