package art.yesulin.file.infrastructure.storage.s3;

import art.yesulin.file.application.storage.StoragePoolTimeoutException;
import art.yesulin.file.application.storage.TemporaryStorageException;
import java.io.EOFException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.util.function.Supplier;
import org.apache.hc.core5.http.ConnectionClosedException;
import org.apache.hc.core5.http.ConnectionRequestTimeoutException;
import org.apache.hc.core5.http.NoHttpResponseException;
import software.amazon.awssdk.core.exception.ApiCallTimeoutException;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.services.s3.model.S3Exception;

final class S3ReadAttempt {

    private S3ReadAttempt() {
    }

    static <T> T execute(Supplier<T> request) {
        try {
            return request.get();
        } catch (SdkException exception) {
            if (isPoolTimeout(exception)) {
                throw new StoragePoolTimeoutException(exception);
            }
            if (isTemporary(exception)) {
                throw new TemporaryStorageException(exception);
            }
            throw exception;
        }
    }

    private static boolean isPoolTimeout(SdkException exception) {
        for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
            if (cause instanceof ConnectionRequestTimeoutException) {
                return true;
            }
        }
        return false;
    }

    private static boolean isTemporary(SdkException exception) {
        if (exception instanceof S3Exception response) {
            int status = response.statusCode();
            return status == 429 || status == 500 || status == 502 || status == 503 || status == 504;
        }
        for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
            if (cause instanceof ApiCallTimeoutException || cause instanceof SocketTimeoutException
                    || cause instanceof SocketException || cause instanceof EOFException
                    || cause instanceof ConnectionClosedException || cause instanceof NoHttpResponseException) {
                return true;
            }
        }
        return false;
    }
}
