package art.yesulin.pdfextraction.presentation.security;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;

/** 프론트 세션과 무관하게 서버 간 callback 경로 전체를 Bearer secret으로만 보호하고, CSRF 예외는 완료 POST 경로로 좁힌다. */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "enabled", havingValue = "true")
public class PdfExtractionCallbackSecurityConfiguration {

    private static final Logger LOGGER = LoggerFactory.getLogger(PdfExtractionCallbackSecurityConfiguration.class);
    private static final String COMPLETION_PATH = "/internal/v1/pdf-extractions/completions";

    private static final String TRANSFER_PATH = "/internal/v1/pdf-extractions/preview-transfers";

    @Bean
    @Order(-1)
    public SecurityFilterChain documentPreviewTransferSecurityFilterChain(
            HttpSecurity http,
            @Value("${yesulin.pdf-extraction.preview-transfer-secret:}") String transferSecret,
            @Value("${yesulin.pdf-extraction.callback-secret:}") String callbackSecret
    ) throws Exception {
        String secret = transferSecret.equals(callbackSecret) ? "" : transferSecret;
        var post = PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, TRANSFER_PATH);
        var resolve = PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, TRANSFER_PATH + "/jobs");
        http.securityMatcher(TRANSFER_PATH, TRANSFER_PATH + "/jobs")
                .authorizeHttpRequests(authorize -> authorize.requestMatchers(post, resolve)
                        .hasRole(PdfExtractionCallbackBearerFilter.WORKER_ROLE).anyRequest().denyAll())
                .csrf(csrf -> csrf.ignoringRequestMatchers(post, resolve))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .requestCache(cache -> cache.disable())
                .anonymous(anonymous -> anonymous.disable())
                .addFilterBefore(new PdfExtractionCallbackBearerFilter(secret), AuthorizationFilter.class);
        return http.build();
    }

    @Bean
    @Order(0)
    public SecurityFilterChain pdfExtractionCallbackSecurityFilterChain(
            HttpSecurity http,
            @Value("${yesulin.pdf-extraction.callback-secret:}") String secret
    ) throws Exception {
        if (!PdfExtractionCallbackBearerFilter.isUsable(secret)) {
            LOGGER.warn("PDF 추출 callback secret이 없거나 {}자 미만이므로 callback 요청을 모두 거부합니다.",
                    PdfExtractionCallbackBearerFilter.MIN_SECRET_LENGTH);
        }
        http.securityMatcher("/internal/v1/pdf-extractions/**")
                .authorizeHttpRequests(authorize -> authorize.anyRequest()
                        .hasRole(PdfExtractionCallbackBearerFilter.WORKER_ROLE))
                .csrf(csrf -> csrf.ignoringRequestMatchers(
                        PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, COMPLETION_PATH),
                        PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST,
                                "/internal/v1/pdf-extractions/previews")))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .requestCache(cache -> cache.disable())
                .anonymous(anonymous -> anonymous.disable())
                .addFilterBefore(new PdfExtractionCallbackBearerFilter(secret), AuthorizationFilter.class);
        return http.build();
    }
}
