import Link from "next/link";

export function NotFoundView() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center">
      <p className="font-mono text-xs text-muted-foreground">404</p>
      <h1>Page not found</h1>
      <Link
        href="/"
        className="text-sm font-medium text-brand-text underline-offset-4 hover:underline"
      >
        Go home
      </Link>
    </div>
  );
}
