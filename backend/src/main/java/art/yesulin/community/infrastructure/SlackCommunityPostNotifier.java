package art.yesulin.community.infrastructure;

import art.yesulin.community.application.CommunityPostNotifier;
import art.yesulin.community.application.CommunityPostPublishedEvent;
import art.yesulin.infrastructure.slack.SlackEnvironment;
import art.yesulin.infrastructure.slack.SlackWebhookClient;
import java.net.URI;
import java.util.List;
import java.util.Map;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

@Slf4j
@Component
public class SlackCommunityPostNotifier implements CommunityPostNotifier {

    private final SlackWebhookClient client;
    private final String webhook;
    private final URI origin;
    private final String heading;

    public SlackCommunityPostNotifier(SlackWebhookClient client, Environment environment,
            @Value("${yesulin.slack.community-post-webhook-url:}") String webhook,
            @Value("${yesulin.community.link-base-url:}") String baseUrl) {
        this.client = client;
        this.webhook = webhook;
        this.origin = resolveOrigin(baseUrl);
        this.heading = SlackEnvironment.nonProductionPrefix(environment) + "예술in 커뮤니티 새 글";
    }

    @Override
    public void notifyPublished(CommunityPostPublishedEvent event) {
        if (webhook.isBlank()) {
            return;
        }
        Thread.ofVirtual().name("community-post-slack").start(() -> send(event));
    }

    private void send(CommunityPostPublishedEvent event) {
        try {
            client.post(webhook, message(event));
        } catch (RuntimeException exception) {
            log.warn("COMMUNITY_POST_NOTIFICATION_FAILED postId={}", event.postId());
        }
    }

    private Map<String, Object> message(CommunityPostPublishedEvent event) {
        String post = origin.resolve("/community/" + event.postId()).toASCIIString();
        String share = post + "?src=kakao_openchat";
        String title = heading + "\n" + event.title();
        String links = "<" + post + "|확인용 링크>\n카카오톡에 복사할 링크\n```" + share + "```";
        return Map.of("text", title + "\n확인용 링크 " + post + "\n카카오톡에 복사할 링크 " + share,
                "mrkdwn", false, "unfurl_links", false, "unfurl_media", false,
                "blocks", List.of(section("plain_text", title), section("mrkdwn", links)));
    }

    private Map<String, Object> section(String textType, String text) {
        return Map.of("type", "section", "text", Map.of("type", textType, "text", text));
    }

    private URI resolveOrigin(String baseUrl) {
        if (webhook.isBlank()) {
            return URI.create("");
        }
        URI uri = URI.create(baseUrl);
        if (uri.getHost() == null || !("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))
                || uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null
                || !(uri.getPath().isEmpty() || "/".equals(uri.getPath()))) {
            throw new IllegalStateException("새 글 Slack 알림을 사용하려면 같은 환경의 커뮤니티 origin을 설정해야 합니다.");
        }
        return uri;
    }
}
