import "server-only";
import { Readable } from "node:stream";
import { drive as googleDrive } from "@googleapis/drive";
import { OAuth2Client } from "google-auth-library";

/** The slice of Google Drive this app uses. Injected so tests never call Google. */
export interface DriveClient {
  /** Idempotent: returns the existing child folder of that name if there is one. */
  createFolder(parentId: string, name: string): Promise<string>;
  createFile(parentId: string, name: string, mimeType: string, body: Buffer | string): Promise<string>;
  updateFile(fileId: string, mimeType: string, body: Buffer | string): Promise<void>;
  deleteFile(fileId: string): Promise<void>;
  /** Moves a file or folder to the Drive trash (recoverable for 30 days). */
  trashFile(fileId: string): Promise<void>;
  /** Whether "anyone with the link" can open the folder. */
  isPubliclyShared(folderId: string): Promise<boolean>;
  /** Who can open the folder (type is user, group, domain or anyone). */
  listPermissions(folderId: string): Promise<{ type: string; label: string }[]>;
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
const stream = (b: Buffer | string) => Readable.from(typeof b === "string" ? Buffer.from(b) : b);

export function googleDriveClient(auth: OAuth2Client): DriveClient {
  const d = googleDrive({ version: "v3", auth });
  return {
    async createFolder(parentId, name) {
      const found = await d.files.list({
        q: `'${esc(parentId)}' in parents and name = '${esc(name)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: "files(id)",
        pageSize: 1,
      });
      const existing = found.data.files?.[0]?.id;
      if (existing) return existing;
      const res = await d.files.create({
        requestBody: { name, parents: [parentId], mimeType: "application/vnd.google-apps.folder" },
        fields: "id",
      });
      if (!res.data.id) throw new Error("drive_no_id");
      return res.data.id;
    },
    async createFile(parentId, name, mimeType, body) {
      const res = await d.files.create({
        requestBody: { name, parents: [parentId] },
        media: { mimeType, body: stream(body) },
        fields: "id",
      });
      if (!res.data.id) throw new Error("drive_no_id");
      return res.data.id;
    },
    async updateFile(fileId, mimeType, body) {
      await d.files.update({ fileId, media: { mimeType, body: stream(body) } });
    },
    async deleteFile(fileId) {
      await d.files.delete({ fileId });
    },
    async trashFile(fileId) {
      await d.files.update({ fileId, requestBody: { trashed: true } });
    },
    async isPubliclyShared(folderId) {
      const res = await d.permissions.list({ fileId: folderId, fields: "permissions(type)" });
      return (res.data.permissions ?? []).some((p) => p.type === "anyone");
    },
    async listPermissions(folderId) {
      const out: { type: string; label: string }[] = [];
      let pageToken: string | undefined;
      do {
        const res = await d.permissions.list({ fileId: folderId, fields: "nextPageToken,permissions(type,emailAddress,displayName)", pageSize: 100, pageToken, supportsAllDrives: true });
        for (const p of res.data.permissions ?? []) out.push({ type: p.type ?? "unknown", label: p.emailAddress ?? p.displayName ?? p.type ?? "unknown" });
        pageToken = res.data.nextPageToken ?? undefined;
      } while (pageToken);
      return out;
    },
  };
}
