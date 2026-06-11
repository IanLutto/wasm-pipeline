// src/modules/deskew.js
// Deskew a scanned document page using OpenCV.js.
//
// Strategy:
//   grayscale → Otsu threshold → findContours → minAreaRect
//   → normalize angle → warpAffine → auto-crop
//
// Memory contract:
//   All intermediate cv.Mat objects are deleted in the finally block.
//   The returned Mat is a CLONE owned by the caller.
//   The caller (pipeline_worker.js) is responsible for deleting it.

function deskewDocument(cv, src) {
    let gray      = null;
    let binary    = null;
    let points    = null;
    let M         = null;
    let rotated   = null;
    let gray2     = null;
    let binary2   = null;
    let contours  = null;
    let hierarchy = null;
    let contours2  = null;
    let hierarchy2 = null;

    try {
        // 1. Grayscale
        gray = new cv.Mat();
        if (src.channels() === 4) {
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        } else if (src.channels() === 3) {
            cv.cvtColor(src, gray, cv.COLOR_RGB2GRAY);
        } else {
            src.copyTo(gray);
        }

        // 2. Otsu threshold — isolates dark ink from white background
        binary = new cv.Mat();
        cv.threshold(gray, binary, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);

        // 3. Find contours — cv.findNonZero is absent in this build
        contours  = new cv.MatVector();
        hierarchy = new cv.Mat();
        cv.findContours(binary, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

        // Merge all contour points into a flat array for minAreaRect
        const allPoints = [];
        for (let i = 0; i < contours.size(); i++) {
            const c = contours.get(i);
            for (let j = 0; j < c.rows; j++) {
                allPoints.push(c.data32S[j * 2]);
                allPoints.push(c.data32S[j * 2 + 1]);
            }
            c.delete();
        }

        if (allPoints.length === 0) {
            console.warn('[deskew] No contours found — returning clone.');
            return src.clone();
        }

        // Build a Nx1 CV_32SC2 Mat from collected points
        points = cv.matFromArray(allPoints.length / 2, 1, cv.CV_32SC2, allPoints);

        // 4. Minimum area rectangle → skew angle
        const rotatedRect = cv.minAreaRect(points);
        let angle = rotatedRect.angle;

        // 5. Normalise angle (OpenCV convention quirks)
        // minAreaRect returns angles in (-90°, 0°]. For near-straight documents
        // this can produce values like -89.8° which after normalisation become
        // 0.2° — safe to skip. The +90 adjustment handles landscape-oriented rects.
        if (angle < -45) angle += 90;

        console.log(`[deskew] Angle: ${rotatedRect.angle.toFixed(2)}° → normalised: ${angle.toFixed(2)}°`);

        // 6. Skip imperceptible rotations — anything under 1° is not worth
        // correcting and avoids unnecessary resampling artefacts on straight docs
        if (Math.abs(angle) < 1.0) {
            console.log('[deskew] Angle below threshold — returning clone.');
            return src.clone();
        }

        // 7. Guard against bad detection — angles above 45° almost always mean
        // the contour detection went wrong (e.g. a mostly blank page, a photo,
        // or a document with large dark borders confusing minAreaRect).
        // Better to return untouched than to apply a destructive rotation.
        if (Math.abs(angle) > 45) {
            console.warn(`[deskew] Angle ${angle.toFixed(2)}° exceeds safe range — skipping.`);
            return src.clone();
        }

        // 8. Build rotation matrix and apply
        const center      = new cv.Point(src.cols / 2, src.rows / 2);
        M                 = cv.getRotationMatrix2D(center, angle, 1.0);
        const dsize       = new cv.Size(src.cols, src.rows);
        const borderColor = src.channels() === 1
            ? new cv.Scalar(255)
            : new cv.Scalar(255, 255, 255, 255);

        rotated = new cv.Mat();
        cv.warpAffine(src, rotated, M, dsize, cv.INTER_LINEAR, cv.BORDER_CONSTANT, borderColor);

        // 9. Auto-crop white borders using contours on the rotated image
        gray2   = new cv.Mat();
        binary2 = new cv.Mat();
        cv.cvtColor(rotated, gray2, cv.COLOR_RGBA2GRAY);
        cv.threshold(gray2, binary2, 240, 255, cv.THRESH_BINARY_INV);

        contours2  = new cv.MatVector();
        hierarchy2 = new cv.Mat();
        cv.findContours(binary2, contours2, hierarchy2, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

        const cropPoints = [];
        for (let i = 0; i < contours2.size(); i++) {
            const c = contours2.get(i);
            for (let j = 0; j < c.rows; j++) {
                cropPoints.push(c.data32S[j * 2]);
                cropPoints.push(c.data32S[j * 2 + 1]);
            }
            c.delete();
        }

        if (cropPoints.length > 0) {
            const cropMat = cv.matFromArray(cropPoints.length / 2, 1, cv.CV_32SC2, cropPoints);
            const rect    = cv.boundingRect(cropMat);
            cropMat.delete();
            return rotated.roi(rect).clone();
        }

        return rotated.clone();

    } catch (err) {
        throw new Error(`Deskew failed: ${err.message}`);

    } finally {
        if (gray)      gray.delete();
        if (binary)    binary.delete();
        if (points)    points.delete();
        if (M)         M.delete();
        if (rotated)   rotated.delete();
        if (gray2)     gray2.delete();
        if (binary2)   binary2.delete();
        if (contours)  contours.delete();
        if (hierarchy) hierarchy.delete();
        if (contours2)  contours2.delete();
        if (hierarchy2) hierarchy2.delete();
    }
}