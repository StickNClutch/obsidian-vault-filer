import pdf from "pdf-parse";

/**
 * Extract text content from a PDF file buffer.
 * Returns null if the PDF has no extractable text (scanned/image PDF) or is corrupted.
 */
export async function extractPdfText(
  buffer: ArrayBuffer
): Promise<string | null> {
  try {
    const data = await pdf(Buffer.from(buffer));
    const text = data.text?.trim();
    return text && text.length > 0 ? text : null;
  } catch {
    return null;
  }
}
