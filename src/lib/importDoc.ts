/** Extraction du texte d'un document importé (txt, md, docx, pdf) ou lecture d'un fichier BPMN. */
export async function readDocument(file: File): Promise<{ kind: "text" | "bpmn"; content: string }> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".bpmn") || name.endsWith(".xml")) return { kind: "bpmn", content: await file.text() };
  if (name.endsWith(".docx")) {
    const mammoth = (await import("mammoth/mammoth.browser")).default as any;
    const res = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return { kind: "text", content: res.value };
  }
  if (name.endsWith(".pdf")) {
    const pdfjs = await import("pdfjs-dist");
    const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      pages.push(tc.items.map((it: any) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join(""));
    }
    return { kind: "text", content: pages.join("\n\n") };
  }
  return { kind: "text", content: await file.text() };
}
