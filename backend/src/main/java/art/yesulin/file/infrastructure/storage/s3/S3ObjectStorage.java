package art.yesulin.file.infrastructure.storage.s3;

import art.yesulin.file.application.storage.ObjectStorage;
import art.yesulin.file.application.storage.ObjectUpload;
import art.yesulin.file.application.storage.PresignedUpload;
import art.yesulin.file.application.storage.StorageReadException;
import art.yesulin.file.application.storage.StoredObjectContent;
import art.yesulin.file.application.storage.StoredObjectMetadata;
import java.io.IOException;
import java.time.Duration;
import java.util.Map;
import java.util.Optional;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.AbortableInputStream;
import software.amazon.awssdk.http.apache5.Apache5HttpClient;
import software.amazon.awssdk.retries.StandardRetryStrategy;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3ClientBuilder;
import software.amazon.awssdk.services.s3.model.CopyObjectRequest;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.MetadataDirective;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;
import software.amazon.awssdk.services.s3.presigner.model.PresignedPutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.model.PutObjectPresignRequest;

public class S3ObjectStorage implements ObjectStorage, AutoCloseable {

    private final S3Client verificationClient;

    private final S3Client s3Client;
    private final S3Presigner presigner;
    private final S3StorageProperties properties;

    public S3ObjectStorage(
            S3Client s3Client, S3Presigner presigner, S3StorageProperties properties, S3ClientBuilder verification
    ) {
        this(s3Client, presigner, properties, singleAttemptClient(verification));
    }

    S3ObjectStorage(S3Client s3Client, S3Presigner presigner, S3StorageProperties properties, S3Client verification) {
        this.verificationClient = verification;
        this.s3Client = s3Client;
        this.presigner = presigner;
        this.properties = properties;
    }

    private static S3Client singleAttemptClient(S3ClientBuilder builder) {
        Duration limit = Duration.ofSeconds(2);
        return builder.httpClientBuilder(Apache5HttpClient.builder()
                        .socketTimeout(limit).connectionTimeout(limit).connectionAcquisitionTimeout(limit))
                .overrideConfiguration(config -> config.retryStrategy(
                        StandardRetryStrategy.builder().maxAttempts(1).build()))
                .build();
    }

    @Override
    public void close() {
        verificationClient.close();
    }

    @Override
    public PresignedUpload createUpload(String objectKey, String contentType, long size) {
        return presign(uploadRequest(objectKey, contentType).build(), Map.of("Content-Type", contentType));
    }

    @Override
    public PresignedUpload createUploadIfAbsent(String objectKey, String contentType) {
        PutObjectRequest request = uploadRequest(objectKey, contentType).ifNoneMatch("*").build();
        return presign(request, Map.of("Content-Type", contentType, "If-None-Match", request.ifNoneMatch()));
    }

    @Override
    public PresignedUpload createUploadIfAbsent(String objectKey, String contentType, long size) {
        PutObjectRequest request = uploadRequest(objectKey, contentType).contentLength(size).ifNoneMatch("*").build();
        return presign(request, Map.of("Content-Type", contentType, "If-None-Match", request.ifNoneMatch()));
    }

    private PutObjectRequest.Builder uploadRequest(String objectKey, String contentType) {
        return PutObjectRequest.builder()
                .bucket(properties.bucket())
                .key(toPhysicalKey(objectKey))
                .contentType(contentType);
    }

    private PresignedUpload presign(PutObjectRequest request, Map<String, String> headers) {
        PutObjectPresignRequest presignRequest = PutObjectPresignRequest.builder()
                .signatureDuration(properties.uploadExpiration())
                .putObjectRequest(request)
                .build();
        PresignedPutObjectRequest signed = presigner.presignPutObject(presignRequest);
        return new PresignedUpload(signed.url().toString(), "PUT", signed.expiration(), headers);
    }

    @Override
    public void put(String objectKey, ObjectUpload upload) {
        put(objectKey, upload, null);
    }

    @Override
    public void put(String objectKey, ObjectUpload upload, Duration timeout) {
        PutObjectRequest.Builder request = PutObjectRequest.builder()
                .bucket(properties.bucket())
                .key(toPhysicalKey(objectKey))
                .contentType(upload.contentType())
                .contentLength(upload.size())
                .cacheControl(upload.cacheControl());
        if (timeout != null) {
            request.overrideConfiguration(config -> config.apiCallTimeout(timeout));
        }
        if (upload.contentDisposition() != null) {
            request.contentDisposition(upload.contentDisposition());
        }
        s3Client.putObject(request.build(), RequestBody.fromInputStream(upload.content(), upload.size()));
    }

    @Override
    public void replaceHeaders(String objectKey, String contentType, String contentDisposition, String cacheControl) {
        String physicalKey = toPhysicalKey(objectKey);
        CopyObjectRequest.Builder request = CopyObjectRequest.builder()
                .sourceBucket(properties.bucket())
                .sourceKey(physicalKey)
                .destinationBucket(properties.bucket())
                .destinationKey(physicalKey)
                .metadataDirective(MetadataDirective.REPLACE)
                .contentType(contentType)
                .cacheControl(cacheControl);
        if (contentDisposition != null) {
            request.contentDisposition(contentDisposition);
        }
        s3Client.copyObject(request.build());
    }

    @Override
    public Optional<StoredObjectMetadata> inspect(String objectKey) {
        HeadObjectRequest request = HeadObjectRequest.builder()
                .bucket(properties.bucket())
                .key(toPhysicalKey(objectKey))
                .build();
        return metadata(s3Client, request);
    }

    @Override
    public Optional<StoredObjectMetadata> inspectOnce(String objectKey, Duration timeout) {
        HeadObjectRequest request = HeadObjectRequest.builder().bucket(properties.bucket())
                .key(toPhysicalKey(objectKey)).overrideConfiguration(config -> config.apiCallTimeout(timeout)).build();
        return S3ReadAttempt.execute(() -> metadata(verificationClient, request));
    }

    private Optional<StoredObjectMetadata> metadata(S3Client client, HeadObjectRequest request) {
        try {
            HeadObjectResponse response = client.headObject(request);
            return Optional.of(new StoredObjectMetadata(response.contentType(), response.contentLength()));
        } catch (S3Exception exception) {
            if (exception.statusCode() == 404) {
                return Optional.empty();
            }
            throw exception;
        }
    }

    @Override
    public String createDownloadUrl(String objectKey) {
        GetObjectRequest request = GetObjectRequest.builder()
                .bucket(properties.bucket())
                .key(toPhysicalKey(objectKey))
                .build();
        GetObjectPresignRequest presignRequest = GetObjectPresignRequest.builder()
                .signatureDuration(properties.downloadExpiration())
                .getObjectRequest(request)
                .build();
        return presigner.presignGetObject(presignRequest).url().toString();
    }

    @Override
    public Optional<byte[]> downloadExact(String key, StoredObjectMetadata expected, Duration timeout) {
        return readExact(s3Client, key, expected, timeout);
    }

    @Override
    public Optional<byte[]> readExact(String key, StoredObjectMetadata expected, Duration timeout) {
        return readExact(verificationClient, key, expected, timeout);
    }

    private Optional<byte[]> readExact(S3Client client, String key, StoredObjectMetadata expected, Duration timeout) {
        try {
            return readPrefix(client, key, expected, Math.toIntExact(expected.size()), timeout);
        } catch (S3Exception exception) {
            throw new StorageReadException(exception.statusCode(), exception);
        } catch (SdkException exception) {
            throw new StorageReadException(0, exception);
        }
    }

    @Override
    public Optional<byte[]> readPrefix(
            String objectKey, StoredObjectMetadata expected, int maxBytes, Duration timeout
    ) {
        return readPrefix(verificationClient, objectKey, expected, maxBytes, timeout);
    }

    private Optional<byte[]> readPrefix(
            S3Client client, String objectKey, StoredObjectMetadata expected, int maxBytes, Duration timeout
    ) {
        if (maxBytes <= 0 || expected.size() <= 0) {
            return Optional.empty();
        }
        GetObjectRequest request = GetObjectRequest.builder()
                .bucket(properties.bucket()).key(toPhysicalKey(objectKey))
                .range("bytes=0-" + (maxBytes - 1))
                .overrideConfiguration(config -> config.apiCallTimeout(timeout)).build();
        int length = (int) Math.min(expected.size(), maxBytes);
        return S3ReadAttempt.execute(() -> fetchPrefix(client, request, expected, length));
    }

    private Optional<byte[]> fetchPrefix(
            S3Client client, GetObjectRequest request, StoredObjectMetadata expected, int length
    ) {
        try {
            return client.getObject(request, (response, input) -> readRange(response, input, expected, length));
        } catch (S3Exception exception) {
            if (exception.statusCode() == 404 || exception.statusCode() == 416) {
                return Optional.empty();
            }
            throw exception;
        }
    }

    private Optional<byte[]> readRange(
            GetObjectResponse response, AbortableInputStream input, StoredObjectMetadata expected, int length
    ) throws IOException {
        if (!matchesRange(response, expected, length)) {
            input.abort();
            return Optional.empty();
        }
        byte[] bytes = input.readNBytes(length);
        if (bytes.length != length || input.read() != -1) {
            input.abort();
            return Optional.empty();
        }
        return Optional.of(bytes);
    }

    private boolean matchesRange(GetObjectResponse response, StoredObjectMetadata expected, int length) {
        String range = "bytes 0-" + (length - 1) + "/" + expected.size();
        return response.sdkHttpResponse().statusCode() == 206
                && range.equals(response.contentRange())
                && response.contentLength() != null && response.contentLength() == length
                && expected.contentType().equalsIgnoreCase(response.contentType());
    }

    @Override
    public Optional<StoredObjectContent> read(String objectKey) {
        GetObjectRequest request = GetObjectRequest.builder()
                .bucket(properties.bucket())
                .key(toPhysicalKey(objectKey))
                .build();
        try {
            var response = s3Client.getObjectAsBytes(request);
            return Optional.of(new StoredObjectContent(response.response().contentType(), response.asByteArray()));
        } catch (S3Exception exception) {
            if (exception.statusCode() == 404) {
                return Optional.empty();
            }
            throw exception;
        }
    }

    @Override
    public Optional<StoredObjectContent> read(String objectKey, int maxBytes, Duration timeout) {
        GetObjectRequest request = GetObjectRequest.builder()
                .bucket(properties.bucket()).key(toPhysicalKey(objectKey))
                .overrideConfiguration(config -> config.apiCallTimeout(timeout)).build();
        try {
            return s3Client.getObject(request, (response, input) -> {
                if (response.contentLength() != null && response.contentLength() > maxBytes) {
                    input.abort();
                    return Optional.empty();
                }
                byte[] bytes = input.readNBytes(maxBytes + 1);
                if (bytes.length > maxBytes) {
                    input.abort();
                    return Optional.empty();
                }
                return Optional.of(new StoredObjectContent(response.contentType(), bytes));
            });
        } catch (S3Exception exception) {
            if (exception.statusCode() == 404) {
                return Optional.empty();
            }
            throw exception;
        }
    }

    @Override
    public void delete(String objectKey) {
        s3Client.deleteObject(DeleteObjectRequest.builder()
                .bucket(properties.bucket())
                .key(toPhysicalKey(objectKey))
                .build());
    }

    @Override
    public String toPublicUrl(String objectKey) {
        return properties.publicBaseUrl() + "/" + removePublicPrefix(objectKey);
    }

    private String toPhysicalKey(String objectKey) {
        return properties.keyPrefix() + "/" + removeLeadingSlash(objectKey);
    }

    private String removeLeadingSlash(String value) {
        return value.replaceFirst("^/+", "");
    }

    private String removePublicPrefix(String objectKey) {
        return removeLeadingSlash(objectKey).replaceFirst("^public/", "");
    }
}
