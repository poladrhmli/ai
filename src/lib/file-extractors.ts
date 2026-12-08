// Client-side text extractors for Office and PDF files.
// Returns extracted text (truncated to a reasonable size) for LLM consumption.

import JSZip from "jszip";

const MAX_CHARS = 200_000;

const truncate = (s: string) =>
  s.length > MAX_CHARS ? s.slice(0, MAX_CHARS) + "\n\n[...kəsildi]" : s;

export async function extractDocx(file: File): Promise<string> {
  // @ts-expect-error - no types for browser entry
  const mammoth = await import("mammoth/mammoth.browser.js");
  const arrayBuffer = await file.arrayBuffer();
  const { value } = await mammoth.extractRawText({ arrayBuffer });
  return truncate(value);
}

export async function extractXlsx(file: File): Promise<string> {
  const XLSX = await import("xlsx");
  const arrayBuffer = await file.arrayBuffer();
  const wb = XLSX.read(arrayBuffer, { type: "array" });
  const out: string[] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const csv = XLSX.utils.sheet_to_csv(ws);
    out.push(`# Səhifə: ${name}\n${csv}`);
  }
  return truncate(out.join("\n\n"));
}

export async function extractPptx(file: File): Promise<string> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slideFiles = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)/)?.[1] ?? "0", 10);
      const nb = parseInt(b.match(/slide(\d+)/)?.[1] ?? "0", 10);
      return na - nb;
    });
  const out: string[] = [];
  for (let i = 0; i < slideFiles.length; i++) {
    const xml = await zip.files[slideFiles[i]].async("string");
    // pull <a:t>...</a:t> text runs
    const texts = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map(
      (m) =>
        m[1]
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'"),
    );
    out.push(`# Slayd ${i + 1}\n${texts.join("\n")}`);
  }
  return truncate(out.join("\n\n"));
}

export async function extractPdf(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  const workerSrc = (
    await import("pdfjs-dist/build/pdf.worker.mjs?url")
  ).default as string;
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  const buf = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: buf }).promise;
  const out: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const txt = content.items
      .map((it: unknown) => (it as { str?: string }).str ?? "")
      .join(" ");
    out.push(`# Səhifə ${i}\n${txt}`);
    if (out.join("\n\n").length > MAX_CHARS) break;
  }
  return truncate(out.join("\n\n"));
}

export async function extractLegacyDoc(_file: File): Promise<string> {
  throw new Error(
    "Köhnə .doc formatı dəstəklənmir. Faylı .docx kimi yadda saxla.",
  );
}

export type ExtractResult = { text: string; label: string };

export async function extractOfficeOrPdf(file: File): Promise<ExtractResult | null> {
  const name = file.name.toLowerCase();
  const type = file.type;

  if (name.endsWith(".docx") || type.includes("wordprocessingml")) {
    return { text: await extractDocx(file), label: "Word sənədi" };
  }
  if (name.endsWith(".xlsx") || name.endsWith(".xlsm") || type.includes("spreadsheetml")) {
    return { text: await extractXlsx(file), label: "Excel cədvəli" };
  }
  if (name.endsWith(".pptx") || type.includes("presentationml")) {
    return { text: await extractPptx(file), label: "PowerPoint təqdimatı" };
  }
  if (name.endsWith(".pdf") || type === "application/pdf") {
    return { text: await extractPdf(file), label: "PDF sənədi" };
  }
  if (name.endsWith(".doc") || name.endsWith(".ppt") || name.endsWith(".xls")) {
    return { text: await extractLegacyDoc(file), label: "Köhnə Office faylı" };
  }
  return null;
}
