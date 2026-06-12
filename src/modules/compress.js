// src/modules/compress.js
// JPEG compression for processed document pages using Canvas toBlob().
//
// Strategy:
//   Draw the RGBA buffer onto an OffscreenCanvas, export as JPEG
//   via toBlob() at an adaptive quality level based on image complexity.
//
//   Simple/clean pages  → higher compression (quality 0.75)
//   Complex/dense pages → lower compression  (quality 0.88)
//
//   JPEG is used over PNG because document pages with continuous tone
//   backgrounds (aged paper, slight gradients) compress far better
//   with JPEG. Pure black-and-white documents could use PNG but JPEG
//   is the safer default for mixed content.
//
// Note: compress.js does NOT use OpenCV — it uses the browser Canvas API.
//       No cv.Mat objects are involved. No WASM memory to manage here.
//
// Returns: Promise<{ blob, arrayBuffer, originalSize, compressedSize, ratio, width, height }>

async function compressPage(rgbaArrayBuffer, width, height) {

    // 1. Measure input size
    const originalSize = rgbaArrayBuffer.byteLength;

    // 2. Draw RGBA buffer onto an OffscreenCanvas
    //    OffscreenCanvas works inside Web Workers — no DOM required
    const canvas = new OffscreenCanvas(width, height);
    const ctx    = canvas.getContext('2d');

    const imageData = new ImageData(
        new Uint8ClampedArray(rgbaArrayBuffer),
        width,
        height
    );
    ctx.putImageData(imageData, 0, 0);

    // 3. Estimate image complexity — pixel variance tells us how much
    //    detail is present. High variance = dense content = less compression.
    const data       = imageData.data;
    let sum = 0, sumSq = 0;
    const sampleStep = 40; // sample every 40th pixel for speed

    let count = 0;
    for (let i = 0; i < data.length; i += 4 * sampleStep) {
        const luma = 0.299 * data[i] + 0.587 * data[i+1] + 0.114 * data[i+2];
        sum   += luma;
        sumSq += luma * luma;
        count++;
    }

    const mean     = sum / count;
    const variance = (sumSq / count) - (mean * mean);

    console.log(`[compress] Complexity variance: ${variance.toFixed(2)}`);

    // 4. Adaptive quality selection
    //    Low variance  = simple page (clean text, white bg) → compress harder
    //    High variance = complex page (photos, stamps, gradients) → preserve more
    const isComplex = variance > 1500;
    const quality   = isComplex ? 0.88 : 0.75;

    console.log(`[compress] Mode: ${isComplex ? 'complex (quality=0.88)' : 'simple (quality=0.75)'}`);

    // 5. Export as JPEG blob
    const blob = await canvas.convertToBlob({
        type:    'image/jpeg',
        quality: quality
    });

    // 6. Convert blob to ArrayBuffer for pipeline transfer
    const compressedBuffer = await blob.arrayBuffer();
    const compressedSize   = compressedBuffer.byteLength;
    const ratio            = ((1 - compressedSize / originalSize) * 100).toFixed(1);

    console.log(`[compress] ${(originalSize / 1024).toFixed(1)}KB → ${(compressedSize / 1024).toFixed(1)}KB (${ratio}% reduction)`);

    return {
        blob,
        arrayBuffer:    compressedBuffer,
        originalSize,
        compressedSize,
        ratio:          parseFloat(ratio),
        width,
        height
    };
}