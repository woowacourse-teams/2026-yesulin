package art.yesulin.pdfextraction.infrastructure;

import art.yesulin.pdfextraction.application.DocumentConversionQueue;
import java.time.Duration;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.sqs.SqsClient;
import tools.jackson.databind.ObjectMapper;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(prefix = "yesulin.pdf-extraction", name = "conversion-relay-enabled", havingValue = "true")
public class DocumentConversionQueueConfiguration {

    @Bean
    SqsClient conversionSqsClient(@Value("${yesulin.storage.s3.region}") String region) {
        return SqsClient.builder().region(Region.of(region))
                .overrideConfiguration(config -> config.apiCallTimeout(Duration.ofSeconds(5)))
                .build();
    }

    @Bean
    public DocumentConversionQueue documentConversionQueue(SqsClient client, ObjectMapper mapper,
            @Value("${yesulin.pdf-extraction.conversion-queue-url}") String queueUrl) {
        if (queueUrl.isBlank()) {
            throw new IllegalArgumentException("A queue URL is required for the document conversion relay");
        }
        return (jobId, generation) -> client.sendMessage(message -> message.queueUrl(queueUrl)
                .messageBody(mapper.writeValueAsString(command(jobId, generation))));
    }
    private Map<String, Object> command(String jobId, int generation) {
        if (generation == 0) {
            return Map.of("jobId", jobId, "operation", "CONVERT");
        }
        return Map.of("jobId", jobId, "operation", "CONVERT", "generation", generation);
    }
}
