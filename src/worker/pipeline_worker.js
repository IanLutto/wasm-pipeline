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
import { deskewDocument } from '../modules/deskew.js';

console.log('[worker] Module worker starting...');

let cvReady = false;

// Load OpenCV from CDN — works in module workers
const script = await import('https://docs.opencv.org/4.8.0/opencv.js');

// Wait for OpenCV runtime to finish compiling
await new Promise((resolve) => {
    if (typeof cv !== 'undefined' && cv.Mat) {
        resolve();
    } else {
        globalThis.Module = {
            onRuntimeInitialized: resolve
        };
    }
});

cvReady = true;
console.log('[worker] OpenCV.js ready ✅');

self.onmessage = async (event) => {
    const { type, payload } = event.data;
    if (type !== 'PROCESS_PAGE') return;

    const { pageIndex, rgbaArrayBuffer, width, height, options } = payload;

    try {
        const imageData = new ImageData(
            new Uint8ClampedArray(rgbaArrayBuffer),
            width,
            height
        );

        let srcMat = cv.matFromImageData(imageData);
        let outputMat;

        if (options.deskew) {
            outputMat = deskewDocument(cv, srcMat);
        } else {
            outputMat = srcMat.clone();
        }

        // Clone output data before deleting Mats
        const outputView = new Uint8ClampedArray(outputMat.data).slice();

        srcMat.delete();
        outputMat.delete();

        self.postMessage({
            type: 'PAGE_DONE',
            payload: {
                pageIndex,
                rgbaArrayBuffer: outputView.buffer,
                width: outputMat.cols,
                height: outputMat.rows
            }
        }, [outputView.buffer]);

    } catch (err) {
        console.error('[worker] Error:', err);
        self.postMessage({
            type: 'ERROR',
            payload: { pageIndex, error: err.message }
        });
    }
};