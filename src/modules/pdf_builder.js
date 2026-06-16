// src/modules/pdf_builder.js
// Assembles processed document pages into a PDF using PDF-lib.
//
// Each page is a compressed JPEG ArrayBuffer from the compress stage.
// PDF-lib embeds each JPEG directly — no re-encoding, no quality loss.
//
// Note: pdf_builder.js does NOT use OpenCV.
//       PDF-lib is loaded via importScripts in pipeline_worker.js.
//
// Returns: Promise<{ blob, arrayBuffer, pageCount, sizeKB }>

async function buildPdf(pages, metadata = {}) {

    // pages = array of { arrayBuffer, width, height } from compress stage
    if (!pages || pages.length === 0) {
        throw new Error('buildPdf: no pages provided');
    }

    console.log(`[pdf] Assembling ${pages.length} page(s)...`);

    // 1. Create a new PDF document
    const pdfDoc = await PDFLib.PDFDocument.create();

    // 2. Set document metadata
    pdfDoc.setTitle(metadata.title       || 'LITES Docs Scanned Document');
    pdfDoc.setAuthor(metadata.author     || 'LITES Docs EDRMS');
    pdfDoc.setSubject(metadata.subject   || 'Scanned Document');
    pdfDoc.setCreator('LITES Docs WASM Pipeline');
    pdfDoc.setCreationDate(new Date());

    // 3. Embed each page
    for (let i = 0; i < pages.length; i++) {
        const page = pages[i];

        console.log(`[pdf] Embedding page ${i + 1} of ${pages.length} — ${page.width}×${page.height}`);

        // Embed the JPEG directly — PDF-lib handles this natively
        const jpegImage = await pdfDoc.embedJpg(page.arrayBuffer);

        // Add a page sized to match the image exactly
        const pdfPage = pdfDoc.addPage([page.width, page.height]);

        // Draw the image filling the entire page
        pdfPage.drawImage(jpegImage, {
            x:      0,
            y:      0,
            width:  page.width,
            height: page.height
        });

        console.log(`[pdf] Page ${i + 1} embedded ✅`);
    }

    // 4. Serialize to bytes
    const pdfBytes = await pdfDoc.save();
    const blob     = new Blob([pdfBytes], { type: 'application/pdf' });
    const sizeKB   = (pdfBytes.byteLength / 1024).toFixed(1);

    console.log(`[pdf] PDF assembled — ${pages.length} page(s), ${sizeKB}KB`);

    return {
        blob,
        arrayBuffer: pdfBytes.buffer,
        pageCount:   pages.length,
        sizeKB:      parseFloat(sizeKB)
    };
}