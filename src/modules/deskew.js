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
/*export function deskewDocument(cv, src) {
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
}*/

// src/modules/deskew.js
// Deskew a scanned document page using OpenCV.js.
//
// Strategy:
//   grayscale → Otsu threshold → findNonZero → minAreaRect
//   → normalize angle → warpAffine → auto-crop
//
// The minAreaRect approach is more robust than Hough lines for
// document pages because it works even when text lines are short
// or fragmented.
//
// Memory contract (WASM):
//   — All intermediate cv.Mat objects are deleted in the finally block.
//   — The returned Mat is a CLONE owned by the caller.
//   — The caller (pipeline_worker.js) is responsible for deleting it.

/**
 * Detects and corrects the rotation of a scanned document page.
 *
 * @param {Object} cv  — OpenCV.js instance (globalThis.cv in the worker)
 * @param {cv.Mat} src — Input Mat, expected RGBA (4-channel, CV_8UC4)
 * @returns {cv.Mat}   — Deskewed Mat (RGBA, same depth). Caller must .delete() it.
 */
export function deskewDocument(cv, src) {

    // Intermediate Mats — all declared here so the finally block can always
    // reach them. Initialised to null so we can guard .delete() calls.
    let gray    = null;
    let binary  = null;
    let points  = null;
    let M       = null;
    let rotated = null;
    let gray2   = null;
    let coords  = null;

    try {
        // ── 1. Grayscale ──────────────────────────────────────────────────────
        gray = new cv.Mat();

        if (src.channels() === 4) {
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        } else if (src.channels() === 3) {
            cv.cvtColor(src, gray, cv.COLOR_RGB2GRAY);
        } else {
            // Already grayscale
            src.copyTo(gray);
        }

        // ── 2. Otsu threshold — isolates dark ink from white background ───────
        binary = new cv.Mat();
        cv.threshold(
            gray,
            binary,
            0,
            255,
            cv.THRESH_BINARY_INV + cv.THRESH_OTSU
        );

        // ── 3. Extract foreground pixel coordinates ───────────────────────────
        points = new cv.Mat();
        cv.findNonZero(binary, points);

        // Guard: blank page — nothing to deskew
        if (points.rows === 0) {
            console.warn('[deskew] No foreground pixels found — returning clone.');
            return src.clone();
        }

        // ── 4. Minimum enclosing rectangle of all foreground pixels ───────────
        // minAreaRect returns { center, size, angle }
        const rotatedRect = cv.minAreaRect(points);
        let angle = rotatedRect.angle;

        // ── 5. Normalise angle (OpenCV convention quirks) ─────────────────────
        // OpenCV returns angles in (-90, 0].
        // For landscape-ish rects the meaning flips, so we adjust:
        if (angle < -45) {
            angle = angle + 90;
        }

        console.log(`[deskew] Raw minAreaRect angle: ${rotatedRect.angle.toFixed(3)}°  →  normalised: ${angle.toFixed(3)}°`);

        // ── 6. Skip rotation for near-perfect scans ───────────────────────────
        // Below 0.3° the visual difference is imperceptible and we avoid
        // unnecessary resampling artefacts.
        if (Math.abs(angle) < 0.3) {
            console.log('[deskew] Angle below threshold — returning clone.');
            return src.clone();
        }

        // ── 7. Build rotation matrix around image centre ──────────────────────
        const center = new cv.Point(src.cols / 2, src.rows / 2);
        M = cv.getRotationMatrix2D(center, angle, 1.0);

        const dsize = new cv.Size(src.cols, src.rows);

        // Border fill: white for RGBA, white for grayscale
        const borderColor = src.channels() === 1
            ? new cv.Scalar(255)
            : new cv.Scalar(255, 255, 255, 255);

        // ── 8. Apply rotation ─────────────────────────────────────────────────
        rotated = new cv.Mat();
        cv.warpAffine(
            src,
            rotated,
            M,
            dsize,
            cv.INTER_LINEAR,
            cv.BORDER_CONSTANT,
            borderColor
        );

        // ── 9. Auto-crop white borders (unpaper-style) ────────────────────────
        // Convert rotated image to grayscale and find the tightest bounding
        // rect of remaining content.
        gray2  = new cv.Mat();
        coords = new cv.Mat();

        // warpAffine output is always RGBA here (same channels as src)
        cv.cvtColor(rotated, gray2, cv.COLOR_RGBA2GRAY);

        // Threshold again so findNonZero sees ink, not the white fill
        let binary2 = new cv.Mat();
        cv.threshold(gray2, binary2, 240, 255, cv.THRESH_BINARY_INV);
        cv.findNonZero(binary2, coords);
        binary2.delete();

        if (coords.rows > 0) {
            const rect    = cv.boundingRect(coords);
            const roiMat  = rotated.roi(rect);
            const result  = roiMat.clone(); // clone so we can safely delete rotated

            // roiMat is a view into rotated — no separate delete needed
            return result;
        }

        // Fallback: crop found nothing, return the full rotated image
        return rotated.clone();

    } catch (error) {
        // Re-throw with context so the worker can surface a useful message
        throw new Error(`[deskew] Processing failed: ${error.message}`);

    } finally {
        // ── WASM memory cleanup ───────────────────────────────────────────────
        // Delete every intermediate Mat that was allocated.
        // Guard each with a null check in case it was never assigned
        // (e.g. an early-return path before that Mat was created).
        if (gray)    gray.delete();
        if (binary)  binary.delete();
        if (points)  points.delete();
        if (M)       M.delete();
        if (rotated) rotated.delete();
        if (gray2)   gray2.delete();
        if (coords)  coords.delete();
    }
}