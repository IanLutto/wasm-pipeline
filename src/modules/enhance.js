// src/modules/enhance.js
// Contrast enhancement and sharpening for scanned document pages.
//
// Strategy:
//   Measure contrast → apply CLAHE → unsharp mask sharpening
//
//   CLAHE (Contrast Limited Adaptive Histogram Equalization):
//     Enhances contrast locally across the image — lifts faded text
//     without blowing out areas that are already dark.
//
//   Unsharp mask:
//     Sharpens text edges after contrast enhancement.
//     Subtracts a blurred version from the original to boost edges.
//
// Memory contract:
//   All intermediate cv.Mat objects deleted in finally block.
//   Returned Mat is a CLONE owned by the caller.

/*function enhanceDocument(cv, src) {
    let gray     = null;
    let enhanced = null;
    let blurred  = null;
    let sharpened = null;
    let rgba     = null;
    let clahe    = null;

    try {
        // 1. Convert to grayscale for processing
        //    CLAHE and unsharp mask work on single-channel images
        gray = new cv.Mat();
        if (src.channels() === 4) {
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
        } else if (src.channels() === 3) {
            cv.cvtColor(src, gray, cv.COLOR_RGB2GRAY);
        } else {
            src.copyTo(gray);
        }

        // 2. Measure contrast — mean pixel brightness tells us how faded the doc is
        //    Dark image (low mean)  → heavily faded, needs strong enhancement
        //    Bright image (high mean) → clean scan, gentle enhancement
        const meanVal   = cv.mean(gray);
        const contrast  = meanVal[0]; // 0–255 scale

        console.log(`[enhance] Contrast (mean brightness): ${contrast.toFixed(2)}`);

        // 3. CLAHE — adaptive contrast enhancement
        //    clipLimit controls how aggressively contrast is boosted
        //    Higher clipLimit = stronger enhancement for faded documents
        //    tileGridSize controls the local region size
        const isFaded   = contrast > 180; // high mean = washed out / low contrast
        const clipLimit = isFaded ? 3.0 : 2.0;

        console.log(`[enhance] Mode: ${isFaded ? 'strong (clip=3.0)' : 'gentle (clip=2.0)'} — CLAHE`);

        clahe    = new cv.CLAHE(clipLimit, new cv.Size(8, 8));
        enhanced = new cv.Mat();
        clahe.apply(gray, enhanced);

        // 4. Unsharp mask — sharpens text edges
        //    Process: blur the enhanced image, then subtract from original
        //    Result: edges (text) are amplified, flat areas unchanged
        blurred  = new cv.Mat();
        sharpened = new cv.Mat();

        cv.GaussianBlur(enhanced, blurred, new cv.Size(0, 0), 2.0);
        cv.addWeighted(enhanced, 1.5, blurred, -0.5, 0, sharpened);

        // 5. Convert grayscale result back to RGBA for the pipeline
        rgba = new cv.Mat();
        cv.cvtColor(sharpened, rgba, cv.COLOR_GRAY2RGBA);

        console.log(`[enhance] Enhancement complete`);

        return rgba.clone();

    } catch (err) {
        throw new Error(`Enhance failed: ${err.message}`);

    } finally {
        if (gray)      gray.delete();
        if (enhanced)  enhanced.delete();
        if (blurred)   blurred.delete();
        if (sharpened) sharpened.delete();
        if (rgba)      rgba.delete();
        if (clahe)     clahe.delete();
    }
}*/

//Preserve colored document
// src/modules/enhance.js
// Contrast enhancement and sharpening for scanned document pages.
//
// Strategy:
//   Convert to YCrCb → enhance Y (luminance) channel only via CLAHE
//   + unsharp mask → recombine → convert back to RGBA.
//
//   Processing only the luminance channel preserves the original document
//   colour (brown paper, blue ink, stamps, logos) while still improving
//   contrast and text crispness.
//
//   CLAHE (Contrast Limited Adaptive Histogram Equalization):
//     Enhances contrast locally — lifts faded text without blowing out
//     areas that are already dark.
//
//   Unsharp mask:
//     Sharpens text edges after contrast enhancement by subtracting a
//     blurred version from the enhanced image.
//
// Memory contract:
//   All intermediate cv.Mat objects deleted in finally block.
//   Returned Mat is a CLONE owned by the caller.

function enhanceDocument(cv, src) {
    let rgb      = null;
    let ycrcb    = null;
    let channels = null;
    let yChannel = null;
    let enhanced = null;
    let blurred  = null;
    let sharpened = null;
    let merged   = null;
    let rgbOut   = null;
    let rgba     = null;
    let clahe    = null;

    try {
        // 1. Convert RGBA → RGB (YCrCb conversion requires 3-channel input)
        rgb = new cv.Mat();
        cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);

        // 2. Convert RGB → YCrCb
        //    Y  = luminance (brightness) — this is what we enhance
        //    Cr = red chrominance  ) these carry the colour — leave untouched
        //    Cb = blue chrominance )
        ycrcb = new cv.Mat();
        cv.cvtColor(rgb, ycrcb, cv.COLOR_RGB2YCrCb);

        // 3. Split into individual channels
        channels = new cv.MatVector();
        cv.split(ycrcb, channels);
        yChannel = channels.get(0); // Y — luminance only

        // 4. Measure contrast on the Y channel
        //    High mean (> 180) = washed out / low contrast → strong enhancement
        //    Low mean          = already good contrast     → gentle enhancement
        const meanVal  = cv.mean(yChannel);
        const contrast = meanVal[0];

        console.log(`[enhance] Contrast (mean brightness): ${contrast.toFixed(2)}`);

        const isFaded   = contrast > 180;
        const clipLimit = isFaded ? 3.0 : 2.0;

        console.log(`[enhance] Mode: ${isFaded ? 'strong (clip=3.0)' : 'gentle (clip=2.0)'} — CLAHE`);

        // 5. Apply CLAHE to Y channel only
        clahe    = new cv.CLAHE(clipLimit, new cv.Size(8, 8));
        enhanced = new cv.Mat();
        clahe.apply(yChannel, enhanced);

        // 6. Unsharp mask — sharpens text edges on the Y channel
        blurred  = new cv.Mat();
        sharpened = new cv.Mat();
        cv.GaussianBlur(enhanced, blurred, new cv.Size(0, 0), 2.0);
        cv.addWeighted(enhanced, 1.5, blurred, -0.5, 0, sharpened);

        // 7. Replace Y channel with sharpened version, keep Cr and Cb untouched
        channels.set(0, sharpened);

        // 8. Merge channels back into YCrCb
        merged = new cv.Mat();
        cv.merge(channels, merged);

        // 9. Convert YCrCb → RGB → RGBA
        rgbOut = new cv.Mat();
        cv.cvtColor(merged, rgbOut, cv.COLOR_YCrCb2RGB);

        rgba = new cv.Mat();
        cv.cvtColor(rgbOut, rgba, cv.COLOR_RGB2RGBA);

        console.log('[enhance] Enhancement complete — colour preserved ✅');

        return rgba.clone();

    } catch (err) {
        throw new Error(`Enhance failed: ${err.message}`);

    } finally {
        if (rgb)       rgb.delete();
        if (ycrcb)     ycrcb.delete();
        if (channels)  channels.delete();
        if (enhanced)  enhanced.delete();
        if (blurred)   blurred.delete();
        if (sharpened) sharpened.delete();
        if (merged)    merged.delete();
        if (rgbOut)    rgbOut.delete();
        if (rgba)      rgba.delete();
        if (clahe)     clahe.delete();
        // Note: yChannel is owned by channels MatVector — deleted with it
    }
}