// src/modules/denoise.js
// Adaptive noise reduction for scanned document pages using OpenCV.js.
//
// Strategy:
//   Measure sharpness via Laplacian variance → choose kernel size →
//   apply Gaussian blur
//
//   Clean scan  (variance ≥ 200) → gentle 3×3 kernel
//   Worn/noisy  (variance <  200) → stronger 5×5 kernel
//
// Memory contract:
//   All intermediate cv.Mat objects deleted in finally block.
//   Returned Mat is a CLONE owned by the caller.

/*function denoiseDocument(cv, src) {
    let gray      = null;
    let laplacian = null;
    let denoised  = null;

    try {
        // 1. Grayscale for sharpness measurement only
        gray = new cv.Mat();
        if (src.channels() === 4) {
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        } else if (src.channels() === 3) {
            cv.cvtColor(src, gray, cv.COLOR_RGB2GRAY);
        } else {
            src.copyTo(gray);
        }

        // 2. Laplacian variance — measures sharpness
        //    High variance = sharp/clean, Low variance = blurry/noisy
        laplacian = new cv.Mat();
        cv.Laplacian(gray, laplacian, cv.CV_64F);

        const mean   = new cv.Mat();
        const stddev = new cv.Mat();
        cv.meanStdDev(laplacian, mean, stddev);
        const sharpness = stddev.data64F[0] * stddev.data64F[0]; // variance
        mean.delete();
        stddev.delete();

        console.log(`[denoise] Sharpness score: ${sharpness.toFixed(2)}`);

        // 3. Adaptive kernel selection
        const isNoisy    = sharpness < 200;
        const kernelSize = isNoisy ? new cv.Size(5, 5) : new cv.Size(3, 3);
        const sigmaX     = isNoisy ? 1.5 : 0.8;

        console.log(`[denoise] Mode: ${isNoisy ? 'heavy (5×5)' : 'gentle (3×3)'}`);

        // 4. Apply Gaussian blur to the full RGBA source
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
}*/

// src/modules/denoise.js
// Adaptive noise reduction for scanned document pages using OpenCV.js.
//
// Strategy:
//   Gaussian blur is intentionally avoided — it reduces noise but blurs
//   text edges, which is the wrong tradeoff for document scanning.
//
//   Instead we use a bilateral filter which smooths flat background areas
//   while preserving sharp text edges — exactly what documents need.
//
//   Sharpness (Laplacian variance) determines filter strength:
//     Clean scan  (variance ≥ 1500) → gentle pass (d=5)
//     Worn/noisy  (variance <  1500) → stronger pass (d=9)
//
// Memory contract:
//   All intermediate cv.Mat objects deleted in finally block.
//   Returned Mat is a CLONE owned by the caller.

function denoiseDocument(cv, src) {
    let gray      = null;
    let laplacian = null;
    let rgb       = null;
    let denoised  = null;
    let rgba      = null;

    try {
        // 1. Grayscale for sharpness measurement only
        gray = new cv.Mat();
        if (src.channels() === 4) {
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        } else if (src.channels() === 3) {
            cv.cvtColor(src, gray, cv.COLOR_RGB2GRAY);
        } else {
            src.copyTo(gray);
        }

        // 2. Laplacian variance — measures sharpness
        //    High variance = sharp/clean scan
        //    Low variance  = blurry/noisy scan
        laplacian = new cv.Mat();
        cv.Laplacian(gray, laplacian, cv.CV_64F);

        const mean   = new cv.Mat();
        const stddev = new cv.Mat();
        cv.meanStdDev(laplacian, mean, stddev);
        const sharpness = stddev.data64F[0] * stddev.data64F[0];
        mean.delete();
        stddev.delete();

        console.log(`[denoise] Sharpness score: ${sharpness.toFixed(2)}`);

        // 3. Choose filter strength based on sharpness
        //    d         — pixel neighbourhood diameter
        //    sigmaColor — how much colour difference is tolerated (edge sensitivity)
        //    sigmaSpace — how much spatial distance is tolerated
        //
        //    Lower sigmaColor = stricter edge preservation (better for clean text)
        //    Higher d + sigmaColor = stronger smoothing (better for heavy noise)
        const isNoisy   = sharpness < 1500;
        const d         = isNoisy ? 9  : 5;
        const sigmaColor = isNoisy ? 50 : 25;
        const sigmaSpace = isNoisy ? 50 : 25;

        console.log(`[denoise] Mode: ${isNoisy ? 'heavy (d=9)' : 'gentle (d=5)'} — bilateral filter`);

        // 4. bilateralFilter requires a 3-channel image (not RGBA)
        //    Convert RGBA → RGB, filter, convert back → RGBA
        rgb      = new cv.Mat();
        denoised = new cv.Mat();
        rgba     = new cv.Mat();

        cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
        cv.bilateralFilter(rgb, denoised, d, sigmaColor, sigmaSpace, cv.BORDER_DEFAULT);
        cv.cvtColor(denoised, rgba, cv.COLOR_RGB2RGBA);

        return rgba.clone();

    } catch (err) {
        throw new Error(`Denoise failed: ${err.message}`);

    } finally {
        if (gray)      gray.delete();
        if (laplacian) laplacian.delete();
        if (rgb)       rgb.delete();
        if (denoised)  denoised.delete();
        if (rgba)      rgba.delete();
    }
}