import { jsPDF } from "jspdf";

export function download(name: string, data: Blob | string, type = "application/octet-stream") {
  const blob = typeof data === "string" ? new Blob([data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function fileName(title: string, ext: string) {
  const base = (title || "processus")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return `${base || "processus"}.${ext}`;
}

/** Rasterise un SVG en PNG (fond blanc). */
export async function svgToPng(svg: string, scale = 2): Promise<{ blob: Blob; width: number; height: number; dataUrl: string }> {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const el = doc.documentElement;
  const vb = (el.getAttribute("viewBox") ?? "0 0 800 600").split(/[\s,]+/).map(Number);
  const width = Math.ceil(Number(el.getAttribute("width")) || vb[2]);
  const height = Math.ceil(Number(el.getAttribute("height")) || vb[3]);
  const img = new Image();
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Impossible de convertir le diagramme en image."));
    img.src = url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/png");
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/png"));
  return { blob, width, height, dataUrl };
}

export async function svgToPdf(svg: string, title: string, subtitle: string): Promise<Blob> {
  const { dataUrl, width, height } = await svgToPng(svg, 2);
  const landscape = width >= height;
  const pdf = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "mm", format: "a4" });
  const pw = pdf.internal.pageSize.getWidth();
  const ph = pdf.internal.pageSize.getHeight();
  const margin = 12;
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.text(title || "Processus", margin, margin + 4);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(110);
  pdf.text(subtitle, margin, margin + 10);
  const top = margin + 16;
  const availW = pw - margin * 2;
  const availH = ph - top - margin;
  const ratio = Math.min(availW / width, availH / height);
  pdf.addImage(dataUrl, "PNG", margin, top, width * ratio, height * ratio);
  return pdf.output("blob");
}
