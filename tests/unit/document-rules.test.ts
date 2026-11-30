import { describe, expect, it } from "vitest";
import {
  documentStoragePath,
  logoStoragePath,
  MAX_AVATAR_BYTES,
  MAX_DOCUMENT_BYTES,
  validateUpload,
} from "@/lib/documents/rules";
import { signPending, verifyPending } from "@/lib/documents/pending";

const TYPE_MESSAGE = "That file type isn't allowed. Upload a PDF, Word document, PNG or JPEG.";
const MB = 1024 * 1024;
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

describe("validateUpload", () => {
  it("refuses a disallowed MIME type", () => {
    expect(validateUpload({ mimeType: "application/x-msdownload", sizeBytes: 1000, fileName: "cv.pdf" }, "document")).toBe(
      TYPE_MESSAGE,
    );
  });

  it("refuses a file over 10 MB", () => {
    expect(validateUpload({ mimeType: "application/pdf", sizeBytes: 15 * MB, fileName: "cv.pdf" }, "document")).toBe(
      "Files must be 10 MB or smaller.",
    );
    expect(MAX_DOCUMENT_BYTES).toBe(10485760);
    expect(validateUpload({ mimeType: "application/pdf", sizeBytes: MAX_DOCUMENT_BYTES, fileName: "cv.pdf" }, "document")).toBeNull();
  });

  it("refuses an extension that does not match the MIME type", () => {
    expect(validateUpload({ mimeType: "image/png", sizeBytes: 1000, fileName: "cv.pdf" }, "document")).toBe(TYPE_MESSAGE);
    expect(validateUpload({ mimeType: "application/pdf", sizeBytes: 1000, fileName: "cv" }, "document")).toBe(TYPE_MESSAGE);
  });

  it("accepts each allowed pairing, case-insensitively", () => {
    for (const [mimeType, fileName] of [
      ["application/pdf", "A.PDF"],
      [DOCX, "offer.docx"],
      ["image/png", "id.png"],
      ["image/jpeg", "id.jpg"],
      ["image/jpeg", "id.JPEG"],
    ] as const) {
      expect(validateUpload({ mimeType, sizeBytes: 5000, fileName }, "document")).toBeNull();
    }
  });

  it("refuses an empty file", () => {
    expect(validateUpload({ mimeType: "application/pdf", sizeBytes: 0, fileName: "cv.pdf" }, "document")).toBe(
      "That file is empty.",
    );
  });

  it("validates avatars", () => {
    expect(validateUpload({ mimeType: "image/jpeg", sizeBytes: 1 * MB, fileName: "photo.jpg" }, "avatar")).toBeNull();
    expect(validateUpload({ mimeType: "application/pdf", sizeBytes: 1000, fileName: "photo.pdf" }, "avatar")).toBe(
      "Photos must be PNG or JPEG.",
    );
    expect(validateUpload({ mimeType: "image/png", sizeBytes: 3 * MB, fileName: "photo.png" }, "avatar")).toBe(
      "Photos must be 2 MB or smaller.",
    );
    expect(MAX_AVATAR_BYTES).toBe(2097152);
  });
});

describe("documentStoragePath", () => {
  it("builds employee/document/vN.ext", () => {
    expect(documentStoragePath("e1", "d1", 3, "pdf")).toBe("e1/d1/v3.pdf");
  });
});

describe("pending upload tokens", () => {
  const payload = {
    kind: "document" as const,
    path: "e/d/v1.pdf",
    employeeId: "e",
    documentId: "d",
    newDocument: true,
    versionNo: 1,
    type: "resume" as const,
    title: "CV",
    mimeType: "application/pdf",
    sizeBytes: 10,
    uploaderId: "u",
  };

  it("round-trips, and rejects tampering, expiry and a different key", () => {
    process.env.APP_ENCRYPTION_KEY = "k".repeat(40);
    const now = 1_000_000;
    const token = signPending(payload, now);
    expect(verifyPending(token, now + 1000)).toMatchObject({ path: "e/d/v1.pdf", uploaderId: "u" });
    expect(verifyPending(token, now + 16 * 60 * 1000)).toBeNull();

    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, "base64url").toString()), path: "x/y/v1.pdf" })).toString("base64url");
    expect(verifyPending(`${forged}.${sig}`, now)).toBeNull();
    expect(verifyPending("garbage", now)).toBeNull();

    process.env.APP_ENCRYPTION_KEY = "z".repeat(40);
    expect(verifyPending(token, now)).toBeNull();
  });

  it("fails closed without a key", () => {
    delete process.env.APP_ENCRYPTION_KEY;
    expect(() => signPending(payload, 1)).toThrow();
    expect(verifyPending("a.b", 1)).toBeNull();
  });
});

describe("logo uploads", () => {
  it("follow the avatar rules", () => {
    expect(validateUpload({ mimeType: "image/png", sizeBytes: 100, fileName: "logo.png" }, "logo")).toBeNull();
    expect(validateUpload({ mimeType: "image/png", sizeBytes: 3 * 1024 * 1024, fileName: "logo.png" }, "logo")).toMatch(/2 MB/);
    expect(validateUpload({ mimeType: "application/pdf", sizeBytes: 100, fileName: "logo.pdf" }, "logo")).toMatch(/PNG or JPEG/);
  });

  it("stores under org/logo-<ts>.<ext>", () => {
    expect(logoStoragePath("png", 123)).toBe("org/logo-123.png");
  });
});
