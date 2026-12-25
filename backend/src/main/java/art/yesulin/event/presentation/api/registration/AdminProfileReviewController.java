package art.yesulin.event.presentation.api.registration;

import art.yesulin.auth.application.MemberPrincipal;
import art.yesulin.auth.application.annotation.LoginMember;
import art.yesulin.auth.application.annotation.LoginRequired;
import art.yesulin.auth.domain.member.MemberType;
import art.yesulin.event.application.review.AdminProfileReviewService;
import art.yesulin.event.application.review.AdminProfileReviewService.Document;
import art.yesulin.event.application.review.AdminProfileReviewService.Summary;
import art.yesulin.event.application.review.ProfileReviewDownloads;
import art.yesulin.global.exception.BusinessException;
import art.yesulin.global.web.RequestLogContext;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@LoginRequired
@RequestMapping("/api/v1/admin/events/{eventId}/profile-review-registrations")
@RequiredArgsConstructor
public class AdminProfileReviewController {

    private final AdminProfileReviewService service;
    private final ProfileReviewDownloads downloads;

    @GetMapping
    public ResponseEntity<Summary> list(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal admin,
            @PathVariable long eventId
    ) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.list(eventId));
    }

    @GetMapping("/{registrationId}/pdf")
    public ResponseEntity<byte[]> pdf(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal admin,
            @PathVariable long eventId, @PathVariable long registrationId
    ) {
        Document document = service.preparePdf(admin.memberId(), eventId, registrationId);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, attachment(document.filename()))
                .body(downloads.read(document));
    }

    @GetMapping("/archive")
    public void archive(
            @LoginMember(roles = MemberType.ADMIN) MemberPrincipal admin,
            @PathVariable long eventId, HttpServletRequest request, HttpServletResponse response
    ) throws IOException {
        final List<Document> documents = service.prepareArchive(admin.memberId(), eventId);
        response.setContentType("application/zip");
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, attachment("profiles-event-%d.zip".formatted(eventId)));
        writeArchive(request, response, documents);
    }

    private void writeArchive(
            HttpServletRequest request, HttpServletResponse response, List<Document> documents
    ) throws IOException {
        try {
            downloads.writeArchive(documents, response.getOutputStream());
        } catch (BusinessException exception) {
            if (response.isCommitted()) {
                RequestLogContext.setErrorCode(request, exception.getErrorCode().code());
                return;
            }
            discardArchive(response);
            throw exception;
        }
    }

    private void discardArchive(HttpServletResponse response) {
        response.resetBuffer();
        response.setContentType(null);
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, null);
    }

    private String attachment(String filename) {
        return ContentDisposition.attachment().filename(filename).build().toString();
    }
}
