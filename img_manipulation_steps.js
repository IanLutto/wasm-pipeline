// Copy this template for every image manipulation step
let srcMatrix = cv.matFromImageData(imageData);
let destMatrix = new cv.Mat();

try {
    // Apply your filter (e.g., Denoise / Contrast)
    cv.cvtColor(srcMatrix, destMatrix, cv.COLOR_RGBA2GRAY, 0);
    // ... further adjustments
} finally {
    // This MUST run to clear the WASM memory heap!
    srcMatrix.delete();
    destMatrix.delete();
}