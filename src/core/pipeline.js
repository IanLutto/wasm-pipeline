console.log('Pipeline Worker initialized and ready to process pages ✨')
// pipeline.js
export class WasmPipelineOrchestrator {
    constructor() {
        // Initialize the Web Worker
        this.worker = new Worker(new URL('../worker/pipeline_worker.js', import.meta.url), { type: 'module' });
        console.log("PIPELINE URL:", import.meta.url);
        this.callbacks = new Map();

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
                    callback.reject(payload.error);
                    this.callbacks.delete(payload.pageIndex);
                }
            }
        };
    }

    processPage(pageIndex, rgbaArrayBuffer, width, height, options = {}) {
        console.log('Pipeline Worker initialized and ready to process');
        return new Promise((resolve, reject) => {
            this.callbacks.set(pageIndex, { resolve, reject });

            const message = {
                type: 'PROCESS_PAGE',
                payload: { pageIndex, rgbaArrayBuffer, width, height, options }
            };

            console.log("MESSO: ", message);

            // CRITICAL: The second argument transfers the buffer instead of copying it
            this.worker.postMessage(message, [rgbaArrayBuffer]);
            console.log("Buffer detached?", rgbaArrayBuffer.byteLength);
        });
    }
}