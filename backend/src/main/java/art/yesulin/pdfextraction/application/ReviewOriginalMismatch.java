package art.yesulin.pdfextraction.application;

import art.yesulin.global.exception.BusinessException;
import art.yesulin.pdfextraction.domain.PdfExtractionErrorCode;

public class ReviewOriginalMismatch extends BusinessException {

    public ReviewOriginalMismatch(PdfExtractionErrorCode code, String message) {
        super(code, message);
    }
}
