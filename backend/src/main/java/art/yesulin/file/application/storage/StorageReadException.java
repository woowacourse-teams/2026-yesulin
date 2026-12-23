package art.yesulin.file.application.storage;

public final class StorageReadException extends RuntimeException {

    private final int status;

    public StorageReadException(int status, Throwable cause) {
        super("저장소 읽기 실패", cause);
        this.status = status;
    }

    public int status() {
        return status;
    }
}
