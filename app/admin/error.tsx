"use client";

import { ErrorView } from "@/components/shell/error-view";

// `retry` re-fetches the segment from the server; `reset` would only re-render the cached error.
export default function PortalError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} />;
}
