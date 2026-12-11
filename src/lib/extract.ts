// Invoice data extraction. INTERFACE OWNED BY THE SUPPLIER PORTAL MODULE (implement body there).
import "server-only";

export type Extracted = { invoiceNumber?: string; invoiceDate?: string; amountBeforeVat?: number; vatAmount?: number; total?: number; currency?: "ILS" | "USD"; confidence: number; text?: string };

/** Extract invoice fields from a PDF/image buffer (text PDFs: real extraction; images: best effort / empty). */
export async function extractInvoice(_buf: Buffer, _mime: string): Promise<Extracted> {
  return { confidence: 0 };
}
