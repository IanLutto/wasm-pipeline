// worker/pipeline_worker.js
// Classic worker — importScripts is required to load opencv.js.
//
/*// Module loading strategy:
//   Our own modules (deskew.js, denoise.js, etc.) are plain JS files that
//   declare functions in the global scope (no import/export keywords).
//   We load them via importScripts() — the same mechanism used for opencv.js.
//   This keeps each module in its own file while staying compatible with the
//   classic worker environment.
//
// To add a new pipeline stage:
//   1. Create src/modules/yourmodule.js with a global function declaration
//   2. Add importScripts('../modules/yourmodule.js') below
//   3. Add an if (options.yourStage) block in the pipeline chain

console.log('[worker] Classic worker loaded. Booting OpenCV.js...');

// ─── Load pipeline modules ────────────────────────────────────────────────────
// These must be plain JS files with no import/export — just function declarations.
// They land on the global (self) scope and are available throughout this worker.

importScripts('../modules/deskew.js');
importScripts('../modules/denoise.js');

console.log('[worker] Pipeline modules loaded: deskew, denoise');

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

console.log('[worker] opencv.js executed, waiting for WASM runtime...');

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

        // ── Pipeline stages ───────────────────────────────────────────────────
        // Each stage takes currentMat, returns a new Mat, frees the intermediate.
        // To add a stage: copy the pattern below with your new module function.

        if (options.deskew) {
            const result = deskewDocument(cvInstance, currentMat);
            if (currentMat !== srcMat) currentMat.delete();
            currentMat = result;
            console.log('[worker] Deskew stage complete');
        }

        if (options.denoise) {
            const result = denoiseDocument(cvInstance, currentMat);
            if (currentMat !== srcMat) currentMat.delete();
            currentMat = result;
            console.log('[worker] Denoise stage complete');
        }

        // If no stage ran, clone so outputMat is always a fresh independent Mat
        if (currentMat === srcMat) currentMat = srcMat.clone();

        // ─────────────────────────────────────────────────────────────────────

        const outputMat  = currentMat;
        const outWidth   = outputMat.cols;
        const outHeight  = outputMat.rows;

        // Copy pixel data out of WASM heap before freeing
        const outputView = new Uint8ClampedArray(outputMat.data).slice();

        srcMat.delete();
        outputMat.delete();

        self.postMessage(
            {
                type: 'PAGE_DONE',
                payload: { pageIndex, rgbaArrayBuffer: outputView.buffer, width: outWidth, height: outHeight }
            },
            [outputView.buffer]
        );

        console.log(`[worker] Page ${pageIndex} done — ${outWidth}×${outHeight}`);

    } catch (err) {
        console.error(`[worker] Error on page ${pageIndex}:`, err);
        self.postMessage({ type: 'ERROR', payload: { pageIndex, error: err.message } });
    }
};*/

// worker/pipeline_worker.js
// Classic worker — importScripts is required to load opencv.js.
//
// Module loading strategy:
//   Our own modules (deskew.js, denoise.js, etc.) are plain JS files that
//   declare functions in the global scope (no import/export keywords).
//   We load them via importScripts() — the same mechanism used for opencv.js.
//
// To add a new pipeline stage:
//   1. Create src/modules/yourmodule.js with a global function declaration
//   2. Add importScripts('../modules/yourmodule.js') below
//   3. Add an if (options.yourStage) block in the pipeline chain

console.log('[worker] Classic worker loaded. Booting OpenCV.js...');

// ─── Load pipeline modules ────────────────────────────────────────────────────

importScripts('../modules/deskew.js');
importScripts('../modules/denoise.js');
importScripts('../modules/enhance.js');
importScripts('../modules/compress.js');
importScripts('../modules/pdf_builder.js');
importScripts('https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js');

console.log('[worker] Pipeline modules loaded: deskew, denoise, enhance, compress, pdf_builder');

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

console.log('[worker] opencv.js executed, waiting for WASM runtime...');

// ─── Message handler ──────────────────────────────────────────────────────────

self.onmessage = async function (event) {
    const { type, payload } = event.data;

    // ── PDF Assembly ──────────────────────────────────────────────────────
    if (type === 'BUILD_PDF') {
        const { pages, metadata } = payload;

        try {
            console.log('[worker] Starting PDF assembly...');
            const result = await buildPdf(pages, metadata);

            self.postMessage({
                type: 'PDF_DONE',
                payload: {
                    arrayBuffer: result.arrayBuffer,
                    pageCount:   result.pageCount,
                    sizeKB:      result.sizeKB
                }
            }, [result.arrayBuffer]);

        } catch (err) {
            console.error('[worker] PDF assembly error:', err);
            self.postMessage({
                type: 'ERROR',
                payload: { pageIndex: -1, error: err.message }
            });
        }

        return;
    }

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

        // ── Pipeline stages ───────────────────────────────────────────────────
        // Each stage takes currentMat, returns a new Mat, frees the intermediate.

        if (options.deskew) {
            const result = deskewDocument(cvInstance, currentMat);
            if (currentMat !== srcMat) currentMat.delete();
            currentMat = result;
            console.log('[worker] Deskew stage complete');
        }

        if (options.denoise) {
            const result = denoiseDocument(cvInstance, currentMat);
            if (currentMat !== srcMat) currentMat.delete();
            currentMat = result;
            console.log('[worker] Denoise stage complete');
        }

        if (options.enhance) {
            const result = enhanceDocument(cvInstance, currentMat);
            if (currentMat !== srcMat) currentMat.delete();
            currentMat = result;
            console.log('[worker] Enhance stage complete');
        }

        // If no stage ran, clone so outputMat is always a fresh independent Mat
        if (currentMat === srcMat) currentMat = srcMat.clone();

        // ─────────────────────────────────────────────────────────────────────

        const outputMat = currentMat;

        // Normalise to RGBA before passing back to the UI canvas.
        // ImageData strictly requires 4-channel RGBA — any grayscale output
        // from a pipeline stage would silently corrupt the canvas without this.
        // Optimisation: if already RGBA, skip the copy and use outputMat directly.
        let finalMat;
        if (outputMat.channels() === 1) {
            finalMat = new cvInstance.Mat();
            cvInstance.cvtColor(outputMat, finalMat, cvInstance.COLOR_GRAY2RGBA, 0);
            outputMat.delete(); // grayscale intermediate no longer needed
        } else {
            finalMat = outputMat; // already RGBA — no copy needed
        }

        const outWidth  = finalMat.cols;
        const outHeight = finalMat.rows;

        // Allocate output buffer and copy pixel data out of WASM heap
        // before any .delete() calls — heap memory is freed on delete
        const outputView = new Uint8ClampedArray(outWidth * outHeight * 4);
        outputView.set(finalMat.data);

        // Free WASM heap — srcMat is always deleted, finalMat is always deleted.
        // outputMat is NOT deleted separately — it's either the same object as
        // finalMat (RGBA path, deleted above via finalMat.delete()) or was already
        // deleted in the grayscale branch above. Deleting it again would crash.
        srcMat.delete();
        finalMat.delete();

        // ── Compress ─────────────────────────────────────────────────
        let transferBuffer = outputView.buffer;
        let compressStats  = null;

        if (options.compress) {
            const compressed  = await compressPage(outputView.buffer, outWidth, outHeight);
            transferBuffer    = compressed.arrayBuffer;
            compressStats     = {
                originalSize:   compressed.originalSize,
                compressedSize: compressed.compressedSize,
                ratio:          compressed.ratio
            };
            console.log('[worker] Compress stage complete');
        }
        // ─────────────────────────────────────────────────────────────

        self.postMessage(
            {
                type: 'PAGE_DONE',
                payload: {
                    pageIndex,
                    rgbaArrayBuffer: transferBuffer,
                    width:           outWidth,
                    height:          outHeight,
                    compressStats
                }
            },
            [transferBuffer]
        );

        console.log(`[worker] Page ${pageIndex} done — ${outWidth}×${outHeight}`);

    } catch (err) {
        console.error(`[worker] Error on page ${pageIndex}:`, err);
        self.postMessage({ type: 'ERROR', payload: { pageIndex, error: err.message } });
    }
};