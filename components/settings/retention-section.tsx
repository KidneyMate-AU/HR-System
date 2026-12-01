import { createServerSupabase } from "@/lib/supabase/server";

/** Read-only: policies are seeded (changes are made in the database with a migration). Nothing is ever deleted automatically. */
export async function RetentionSection() {
  const db = await createServerSupabase();
  const [{ data: policies, error }, { data: flags }] = await Promise.all([
    db.from("retention_policies").select("record_type, years, legal_hold, notes").order("record_type"),
    db.from("retention_flags").select("record_type"),
  ]);
  if (error) return <p role="alert" className="text-sm text-destructive">Couldn&apos;t load retention policies. Refresh to try again.</p>;
  const counts = new Map<string, number>();
  for (const f of flags ?? []) counts.set(f.record_type ?? "", (counts.get(f.record_type ?? "") ?? 0) + 1);
  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Records are flagged once they are older than their period, counted from the end of the Australian financial year of the record date.
        Deletion is never automatic.
      </p>
      <table className="w-full text-left text-sm" data-testid="retention-table">
        <thead>
          <tr className="border-b"><th className="py-1 pr-3 font-medium">Record type</th><th className="pr-3 font-medium">Keep for</th><th className="pr-3 font-medium">Legal hold</th><th className="font-medium">Flagged</th></tr>
        </thead>
        <tbody>
          {(policies ?? []).map((p) => (
            <tr key={p.record_type} className="border-b">
              <td className="py-1 pr-3">{p.record_type.replaceAll("_", " ")}</td>
              <td className="pr-3">{p.years == null ? "Indefinitely" : `${p.years} years`}</td>
              <td className="pr-3">{p.legal_hold ? "Yes" : "No"}</td>
              <td>{counts.get(p.record_type) ?? 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
