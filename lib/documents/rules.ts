export const DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/png",
  "image/jpeg",
] as const;
export const MAX_DOCUMENT_BYTES = 10485760;
export const AVATAR_MIME_TYPES = ["image/png", "image/jpeg"] as const;
export const MAX_AVATAR_BYTES = 2097152;

export const DOCUMENT_BUCKET = "hr-documents";
export const AVATAR_BUCKET = "avatars";

export type UploadKind = "document" | "avatar" | "logo";

const EXTENSIONS: Record<string, readonly string[]> = {
  "application/pdf": ["pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
};

const TYPE_MESSAGE = "That file type isn't allowed. Upload a PDF, Word document, PNG or JPEG.";
const PHOTO_TYPE_MESSAGE = "Photos must be PNG or JPEG.";

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase();
}

/** The extension stored objects use for a MIME type, or null if it isn't allowed at all. */
export function canonicalExtension(mimeType: string): string | null {
  return EXTENSIONS[mimeType]?.[0] ?? null;
}

/** An error message for a file that must not be uploaded, or null when it is acceptable. */
export function validateUpload(
  input: { mimeType: string; sizeBytes: number; fileName: string },
  kind: UploadKind,
): string | null {
  const allowed: readonly string[] = kind !== "document" ? AVATAR_MIME_TYPES : DOCUMENT_MIME_TYPES;
  const typeMessage = kind !== "document" ? PHOTO_TYPE_MESSAGE : TYPE_MESSAGE;
  if (!allowed.includes(input.mimeType)) return typeMessage;
  if (!EXTENSIONS[input.mimeType]?.includes(extensionOf(input.fileName))) return typeMessage;
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) return "That file is empty.";
  if (kind !== "document") {
    return input.sizeBytes > MAX_AVATAR_BYTES ? "Photos must be 2 MB or smaller." : null;
  }
  return input.sizeBytes > MAX_DOCUMENT_BYTES ? "Files must be 10 MB or smaller." : null;
}

export function documentStoragePath(employeeId: string, documentId: string, versionNo: number, ext: string): string {
  return `${employeeId}/${documentId}/v${versionNo}.${ext}`;
}

export function avatarStoragePath(employeeId: string, ext: string, now: number): string {
  return `${employeeId}/avatar-${now}.${ext}`;
}

export function logoStoragePath(ext: string, now: number): string {
  return `org/logo-${now}.${ext}`;
}
