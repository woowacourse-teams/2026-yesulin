package art.yesulin.pdfextraction.application;

@FunctionalInterface
public interface DocumentConversionQueue {

    void send(String jobId, int generation);
}
