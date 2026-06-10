console.log('Pipeline Worker initialized and ready to process pages ✨')
// pipeline.js
// src/core/pipeline.js
// WasmPipelineOrchestrator — main thread entry point
// Spawns the Web Worker and routes processPage() calls to it

export class WasmPipelineOrchestrator {
    constructor() {
        // Spawn the pipeline worker as an ES module
        this.worker = new Worker(
            new URL('../worker/pipeline_worker.js', import.meta.url),
            { /* classic worker — no type:module */ }
        );

        console.log('[pipeline] Orchestrator created. Worker URL:', import.meta.url);

        // Map of pageIndex → { resolve, reject } for pending jobs
        this.callbacks = new Map();

        // Route all incoming messages from the worker
        this.worker.onmessage = (event) => {
            const { type, payload } = event.data;

            if (type === 'PAGE_DONE') {
                const callback = this.callbacks.get(payload.pageIndex);
                if (callback) {
                    callback.resolve(payload);
                    this.callbacks.delete(payload.pageIndex);
                }

            } else if (type === 'ERROR') {
                const callback = this.callbacks.get(payload.pageIndex);
                if (callback) {
                    callback.reject(new Error(payload.error));
                    this.callbacks.delete(payload.pageIndex);
                }

            } else if (type === 'OPENCV_READY') {
                console.log('[pipeline] Worker confirmed OpenCV.js is ready ✅');
            }
        };

        // Surface unhandled worker errors to the console
        this.worker.onerror = (err) => {
            console.error('[pipeline] Unhandled worker error:', err.message);
        };
    }

    /**
     * Send a page buffer to the worker for processing.
     *
     * @param {number}      pageIndex       — zero-based page number
     * @param {ArrayBuffer} rgbaArrayBuffer — raw RGBA pixel data
     * @param {number}      width           — image width in pixels
     * @param {number}      height          — image height in pixels
     * @param {object}      options         — pipeline flags e.g. { deskew: true, denoise: false }
     * @returns {Promise<{ rgbaArrayBuffer, width, height, pageIndex }>}
     */
    processPage(pageIndex, rgbaArrayBuffer, width, height, options = {}) {
        return new Promise((resolve, reject) => {
            this.callbacks.set(pageIndex, { resolve, reject });

            const message = {
                type: 'PROCESS_PAGE',
                payload: { pageIndex, rgbaArrayBuffer, width, height, options }
            };

            console.log(`[pipeline] Dispatching page ${pageIndex} to worker`, options);

            // Transfer the buffer — zero-copy, avoids duplicating large image data in memory
            this.worker.postMessage(message, [rgbaArrayBuffer]);

            // After transfer, byteLength becomes 0 — this is expected
            console.log(`[pipeline] Buffer transferred. byteLength after transfer: ${rgbaArrayBuffer.byteLength}`);
        });
    }

    /**
     * Terminate the worker when no longer needed.
     * Call this when the scan session is complete.
     */
    terminate() {
        this.worker.terminate();
        console.log('[pipeline] Worker terminated.');
    }
}