// pdf-read.js - opens a PDF file on the device with pdf.js (bundled in lib/pdfjs/)
// and returns the parsed report. The file never leaves the phone or laptop.

import { groupIntoLines, parseReport } from './college-parse.js';

let pdfjsPromise = null;

// Load pdf.js only the first time a PDF is opened.
function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../lib/pdfjs/pdf.min.mjs').then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('../lib/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

// Read every page's text and parse it.
// Returns { header, rows, problems, looksLikeReport } (see college-parse.js).
export async function readCollegePdf(arrayBuffer) {
  const pdfjs = await loadPdfJs();
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(arrayBuffer),
      // Never fetch fonts or anything else: only the text is needed.
      disableFontFace: true,
      useSystemFonts: false,
      isEvalSupported: false,
    }).promise;
  } catch {
    return { header: {}, rows: [], problems: [], looksLikeReport: false };
  }
  const items = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    for (const it of content.items) {
      if (typeof it.str === 'string') items.push({ str: it.str, x: it.transform[4], y: it.transform[5], page: p });
    }
  }
  await doc.destroy();
  return parseReport(groupIntoLines(items));
}
