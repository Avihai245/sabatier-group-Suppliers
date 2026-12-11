// Contract & e-signature service. INTERFACE OWNED BY THE CONTRACTS MODULE (implement bodies there).
// Other modules (supplier onboarding, portal) call these functions.
import "server-only";

export type SignInput = { imageData: string; typedName: string; ip: string; userAgent: string; otpVerified: boolean };

/** Create a Contract (status pending_supplier) from a template for a supplier, generate its PDF, create Signature rows
 *  per template signer order, and (optionally) email the first signer a /sign/[token] link. Returns the contract id. */
export async function createContractFromTemplate(_o: { orgId: string; supplierId: string; templateId: string; createdById?: string | null; title?: string; value?: string; send?: boolean }): Promise<{ contractId: string; firstSignatureToken: string | null }> {
  throw new Error("not implemented");
}

/** Apply a signature (by signature token). Advances contract status, emails the next signer, and when all signed
 *  stamps the final PDF (signatures + audit page + sha256) and activates the contract. */
export async function applySignature(_token: string, _s: SignInput): Promise<{ contractId: string; completed: boolean }> {
  throw new Error("not implemented");
}

/** Absolute storage path (relative to UPLOAD_DIR) of the contract's current PDF, generating it if missing. */
export async function ensureContractPdf(_contractId: string): Promise<string> {
  throw new Error("not implemented");
}
