"use client";

import { ErrorView } from "@/components/shell/error-view";
import "./globals.css";

/** Replaces the root layout when it fails, so it brings its own document and styles. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <title>Something went wrong · KidneyMate</title>
        <ErrorView error={error} retry={retry} />
      </body>
    </html>
  );
}
