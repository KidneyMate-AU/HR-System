/** Shown instead of a form when an emailed link can't be used. Says nothing about the account. */
export function InvalidLinkNotice({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-md border bg-muted px-3 py-2 text-sm text-foreground">
      {message}
    </p>
  );
}
