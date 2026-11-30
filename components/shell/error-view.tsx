"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/**
 * Shared fallback for the error boundaries. Shows no error details: in production Next
 * already replaces server error messages with a digest, and the digest is enough to
 * find the server log entry.
 */
export function ErrorView({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div
      role="alert"
      className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center"
    >
      <h1>Something went wrong</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        We couldn&apos;t load this page. Please try again in a moment.
      </p>
      <Button variant="outline" onClick={() => retry()}>
        Try again
      </Button>
    </div>
  );
}
