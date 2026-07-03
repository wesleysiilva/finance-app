// Browser-only: extract text tokens from a Santander PDF with pdf.js and run
// the pure parser. The raw file never leaves the browser (privacy: only the
// parsed, structured rows are later sent to the server).
import { parseFatura, type FaturaPage, type ParsedBill } from "@/lib/card/faturaParser";

export async function extractFatura(file: File): Promise<ParsedBill> {
  const pdfjs = await import("pdfjs-dist");
  // Served from /public (copied from node_modules/pdfjs-dist/build) so the
  // worker resolves reliably regardless of bundler. Keep in sync with the
  // pdfjs-dist version via `npm run copy-pdf-worker`.
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;

  const pages: FaturaPage[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const vp = page.getViewport({ scale: 1 });
    pages.push({
      width: vp.width,
      tokens: tc.items
        .map((it) => {
          const item = it as { str?: string; transform?: number[] };
          if (!item.str || !item.transform) return null;
          return { str: item.str, x: item.transform[4], y: item.transform[5] };
        })
        .filter((t): t is { str: string; x: number; y: number } => !!t && !!t.str.trim()),
    });
  }

  return parseFatura(pages);
}
