/**
 * PUTs a file to a Supabase signed upload URL with progress events. The request mirrors
 * supabase-js `uploadToSignedUrl` for a Blob: a multipart body with `cacheControl` and the
 * file under an empty field name, plus `x-upsert: false` (the token is in the URL already).
 */
export function uploadToSignedUrlWithProgress(
  signedUrl: string,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error("The file could not be uploaded. Please try again."));
    };
    xhr.onerror = () => reject(new Error("The file could not be uploaded. Check your connection and try again."));
    xhr.onabort = () => reject(new Error("The upload was cancelled."));
    const body = new FormData();
    body.append("cacheControl", "3600");
    body.append("", file);
    xhr.send(body);
  });
}
