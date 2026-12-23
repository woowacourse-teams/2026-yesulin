package art.yesulin.event.application.review;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.io.RandomAccessReadBuffer;
import org.apache.pdfbox.pdfparser.PDFParser;
import org.apache.pdfbox.pdmodel.PDDocument;

final class ProfileReviewPdf {

    private static final Pattern HEADER = Pattern.compile("%PDF-(?:1\\.[0-7]|2\\.0)[\\r\\n]");
    private static final Pattern TRAILER = Pattern.compile("startxref\\s+(\\d{1,10})\\s+%%EOF\\s*\\z");

    private ProfileReviewPdf() {
    }

    static boolean readable(byte[] bytes) {
        if (!hasHeader(bytes) || !hasTrailer(bytes)) {
            return false;
        }
        try (RandomAccessReadBuffer source = new RandomAccessReadBuffer(bytes);
                PDDocument document = new PDFParser(source).parse(false)) {
            return document.getNumberOfPages() > 0
                    && COSName.PAGE.equals(document.getPage(0).getCOSObject().getCOSName(COSName.TYPE));
        } catch (IOException | IllegalArgumentException | IllegalStateException | IndexOutOfBoundsException error) {
            return false;
        }
    }

    private static boolean hasHeader(byte[] bytes) {
        String head = new String(bytes, 0, Math.min(16, bytes.length), StandardCharsets.ISO_8859_1);
        return HEADER.matcher(head).lookingAt();
    }

    private static boolean hasTrailer(byte[] bytes) {
        int start = Math.max(0, bytes.length - 1024);
        String tail = new String(bytes, start, bytes.length - start, StandardCharsets.ISO_8859_1);
        Matcher trailer = TRAILER.matcher(tail);
        if (!trailer.find()) {
            return false;
        }
        long offset = Long.parseLong(trailer.group(1));
        return offset >= 9 && offset < start + trailer.start();
    }
}
