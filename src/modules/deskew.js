/// <reference path="../vendor/opencv.d.ts" />

/**
 * Detects skew, corrects rotation, and cleans borders (unpaper-style).
 *
 * Pipeline:
 * grayscale → threshold → foreground extraction →
 * minAreaRect → angle normalization → rotate → crop
 *
 * @param {Object} cv OpenCV.js instance
 * @param {*} src Input cv.Mat (RGBA or Grayscale)
 * @returns {*} Deskewed cv.Mat
 */
export function deskewDocument(cv, src) {
    let gray = new cv.Mat();
    let binary = new cv.Mat();
    let points = new cv.Mat();
    let rotated = new cv.Mat();
    let M = null;

    try {
        // 1. Grayscale conversion
        if (src.channels() === 4) {
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        } else {
            src.copyTo(gray);
        }

        // 2. Otsu threshold (robust for documents)
        cv.threshold(
            gray,
            binary,
            0,
            255,
            cv.THRESH_BINARY_INV + cv.THRESH_OTSU
        );

        // 3. Extract foreground pixels
        cv.findNonZero(binary, points);

        // Fallback: no content detected
        if (points.rows === 0) {
            return src.clone();
        }

        // 4. Minimum area rectangle
        let rotatedRect = cv.minAreaRect(points);
        let angle = rotatedRect.angle;

        // 5. Normalize angle (OpenCV quirks)
        if (angle < -45) {
            angle = angle + 90;
        }

        // 6. Early exit for near-perfect scans
        if (Math.abs(angle) < 0.3) {
            return src.clone();
        }

        // 7. Rotation matrix
        let center = new cv.Point(src.cols / 2, src.rows / 2);
        M = cv.getRotationMatrix2D(center, angle, 1.0);

        let dsize = new cv.Size(src.cols, src.rows);

        // 8. Adaptive border color
        let borderColor =
            src.channels() === 1
                ? new cv.Scalar(255)
                : new cv.Scalar(255, 255, 255, 255);

        // 9. Rotate
        cv.warpAffine(
            src,
            rotated,
            M,
            dsize,
            cv.INTER_LINEAR,
            cv.BORDER_CONSTANT,
            borderColor
        );

        // 10. Auto-crop to remove white borders (unpaper behavior)
        let gray2 = new cv.Mat();
        cv.cvtColor(rotated, gray2, cv.COLOR_RGBA2GRAY);

        let coords = new cv.Mat();
        cv.findNonZero(gray2, coords);

        if (coords.rows > 0) {
            let rect = cv.boundingRect(coords);
            let cropped = rotated.roi(rect);

            // cleanup intermediate mats
            gray2.delete();
            coords.delete();

            return cropped;
        }

        gray2.delete();
        return rotated;

    } catch (error) {
        throw new Error(`Deskew failed: ${error.message}`);
    } finally {
        // WASM memory cleanup
        gray.delete();
        binary.delete();
        points.delete();
        if (M) M.delete();
    }
}