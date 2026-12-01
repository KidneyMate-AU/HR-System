// Shared by the browser (early feedback) and the server (authoritative).
export const MAX_ATTACHMENT_BYTES = 10485760;
export const ATTACHMENT_EXT: Record<string, readonly string[]> = {
  "application/pdf": ["pdf"],
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "text/plain": ["txt"],
  "text/csv": ["csv"],
};
export function validateAttachmentClient(f: { mimeType: string; sizeBytes: number; fileName: string }): string | null {
  const ext = f.fileName.slice(f.fileName.lastIndexOf(".") + 1).toLowerCase();
  if (!ATTACHMENT_EXT[f.mimeType]?.includes(ext)) return "Attach a PDF, PNG, JPEG, Word, text or CSV file.";
  if (!Number.isFinite(f.sizeBytes) || f.sizeBytes <= 0) return "That file is empty.";
  if (f.sizeBytes > MAX_ATTACHMENT_BYTES) return "Files must be 10 MB or smaller.";
  return null;
}

