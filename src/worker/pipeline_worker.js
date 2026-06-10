console.log('Pipeline Worker initialized and ready to process pages ✨')

// worker/pipeline_worker.js
/*import { deskewDocument } from '../modules/deskew.js';

console.log("Worker initialized. Starting asynchronous OpenCV compilation loader...");

import { deskewDocument } from '../modules/deskew.js';

console.log("Worker initialized");

let cvInstance = null;

self.Module = {
    locateFile: (path) => '../vendor/' + path,

    onRuntimeInitialized: () => {
        self.cv = cv;
        cvInstance = cv;

        console.log("🚀 OpenCV READY IN WORKER");

        self.postMessage({ type: "OPENCV_READY" });
    }
};

importScripts('../vendor/opencv.js');
importScripts('../core/pipeline.js');

self.onmessage = async (event) => {
    const { type, payload } = event.data;

    if (type !== 'PROCESS_PAGE') return;

    const { pageIndex, rgbaArrayBuffer, width, height, options } = payload;

    try {
        console.log(`Processing page ${pageIndex}`);

        if (!cvInstance) {
            throw new Error("OpenCV not initialized yet");
        }

        const imageData = new ImageData(
            new Uint8ClampedArray(rgbaArrayBuffer),
            width,
            height
        );

        let srcMat = cvInstance.matFromImageData(imageData);

        let outputMat = options.deskew
            ? deskewDocument(cvInstance, srcMat)
            : srcMat.clone();

        const outputView = new Uint8ClampedArray(outputMat.data);

        self.postMessage({
            type: "PAGE_DONE",
            payload: {
                pageIndex,
                rgbaArrayBuffer: outputView.buffer,
                width: outputMat.cols,
                height: outputMat.rows
            }
        }, [outputView.buffer]);

        srcMat.delete();
        outputMat.delete();

    } catch (err) {
        console.error("Worker error:", err);

        self.postMessage({
            type: "ERROR",
            payload: {
                error: err.message
            }
        });
    }
};*/

// worker/pipeline_worker.js
// Classic worker (NOT type:module) — required because importScripts() is the
// only reliable way to load opencv.js (a non-ES-module) inside a Web Worker.

console.log('[worker] Classic worker loaded. Booting OpenCV.js...');

// ─── OpenCV.js bootstrap ──────────────────────────────────────────────────────

let cvInstance = null;

self.Module = {
    onRuntimeInitialized() {
        cvInstance = self.cv;
        console.log('[worker] OpenCV WASM runtime ready ✅');
        self.postMessage({ type: 'OPENCV_READY' });
    }
};

importScripts('/src/vendor/opencv.js');

console.log('[worker] opencv.js script executed, waiting for WASM runtime...');

// ─── Deskew (inlined) ─────────────────────────────────────────────────────────

function deskewDocument(cv, src) {
    let gray    = null;
    let binary  = null;
    let points  = null;
    let M       = null;
    let rotated = null;
    let gray2   = null;
    let binary2 = null;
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

        // 2. Threshold
        binary = new cv.Mat();
        cv.threshold(gray, binary, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);

        // 3. Find contours — replaces findNonZero which is absent in this build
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

        // 5. Normalise angle (OpenCV convention)
        if (angle < -45) angle += 90;

        console.log(`[deskew] Angle: ${rotatedRect.angle.toFixed(2)}° → normalised: ${angle.toFixed(2)}°`);

        // 6. Skip trivial rotations
        if (Math.abs(angle) < 0.3) {
            console.log('[deskew] Angle below threshold — returning clone.');
            return src.clone();
        }

        // 7. Rotate
        const center      = new cv.Point(src.cols / 2, src.rows / 2);
        M                 = cv.getRotationMatrix2D(center, angle, 1.0);
        const dsize       = new cv.Size(src.cols, src.rows);
        const borderColor = src.channels() === 1
            ? new cv.Scalar(255)
            : new cv.Scalar(255, 255, 255, 255);

        rotated = new cv.Mat();
        cv.warpAffine(src, rotated, M, dsize, cv.INTER_LINEAR, cv.BORDER_CONSTANT, borderColor);

        // 8. Auto-crop white borders using contours on the rotated image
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
            const result = rotated.roi(rect).clone();
            return result;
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

// ─── Denoise (inlined) ────────────────────────────────────────────────────────

function denoiseDocument(cv, src) {
    let gray      = null;
    let laplacian = null;
    let denoised  = null;
    let srcClone  = null;

    try {
        // 1. Convert to grayscale for sharpness measurement
        gray = new cv.Mat();
        if (src.channels() === 4) {
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        } else if (src.channels() === 3) {
            cv.cvtColor(src, gray, cv.COLOR_RGB2GRAY);
        } else {
            src.copyTo(gray);
        }

        // 2. Measure sharpness using Laplacian variance
        // High variance = sharp/clean scan, Low variance = blurry/noisy
        laplacian = new cv.Mat();
        cv.Laplacian(gray, laplacian, cv.CV_64F);

        const mean   = new cv.Mat();
        const stddev = new cv.Mat();
        cv.meanStdDev(laplacian, mean, stddev);

        const sharpness = stddev.data64F[0] * stddev.data64F[0]; // variance
        mean.delete();
        stddev.delete();

        console.log(`[denoise] Sharpness score: ${sharpness.toFixed(2)}`);

        // 3. Choose kernel size based on sharpness
        // < 200  → heavy noise (old/worn doc) → 5×5 kernel
        // ≥ 200  → clean scan                → 3×3 kernel (gentle)
        const isNoisy     = sharpness < 200;
        const kernelSize  = isNoisy ? new cv.Size(5, 5) : new cv.Size(3, 3);
        const sigmaX      = isNoisy ? 1.5 : 0.8;

        console.log(`[denoise] Mode: ${isNoisy ? 'heavy (5×5)' : 'gentle (3×3)'}`);

        // 4. Apply Gaussian blur to the full RGBA image
        denoised = new cv.Mat();
        cv.GaussianBlur(src, denoised, kernelSize, sigmaX, sigmaX, cv.BORDER_DEFAULT);

        return denoised.clone();

    } catch (err) {
        throw new Error(`Denoise failed: ${err.message}`);

    } finally {
        if (gray)      gray.delete();
        if (laplacian) laplacian.delete();
        if (denoised)  denoised.delete();
    }
}

// ─── Message handler ──────────────────────────────────────────────────────────

self.onmessage = function (event) {
    const { type, payload } = event.data;
    if (type !== 'PROCESS_PAGE') return;

    const { pageIndex, rgbaArrayBuffer, width, height, options } = payload;

    if (!cvInstance) {
        self.postMessage({
            type: 'ERROR',
            payload: { pageIndex, error: 'OpenCV not ready yet — please retry.' }
        });
        return;
    }

    try {
        console.log(`[worker] Processing page ${pageIndex}`, options);

        const imageData = new ImageData(new Uint8ClampedArray(rgbaArrayBuffer), width, height);
        let srcMat     = cvInstance.matFromImageData(imageData);
        let currentMat = srcMat;

        // ── Pipeline stages ──────────────────────────────────────────
        if (options.deskew) {
            const result = deskewDocument(cvInstance, currentMat);
            if (currentMat !== srcMat) currentMat.delete(); // free intermediate
            currentMat = result;
        }

        if (options.denoise) {
            const result = denoiseDocument(cvInstance, currentMat);
            if (currentMat !== srcMat) currentMat.delete(); // free intermediate
            currentMat = result;
        }

        // If neither stage ran, clone so outputMat is always a fresh Mat
        if (currentMat === srcMat) currentMat = srcMat.clone();
        // ─────────────────────────────────────────────────────────────

        let outputMat = currentMat;

        const outWidth   = outputMat.cols;
        const outHeight  = outputMat.rows;
        const outputView = new Uint8ClampedArray(outputMat.data).slice();

        srcMat.delete();    // always free the source
        outputMat.delete(); // always free the output

        self.postMessage(
            { type: 'PAGE_DONE', payload: { pageIndex, rgbaArrayBuffer: outputView.buffer, width: outWidth, height: outHeight } },
            [outputView.buffer]
        );

        console.log(`[worker] Page ${pageIndex} done — ${outWidth}×${outHeight}`);

    } catch (err) {
        console.error(`[worker] Error on page ${pageIndex}:`, err);
        self.postMessage({ type: 'ERROR', payload: { pageIndex, error: err.message } });
    }
};