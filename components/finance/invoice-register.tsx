import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/finance/fees";
import { INVOICE_STATUS_LABELS, type InvoiceStatus } from "@/lib/finance/invoices";

export type RegisterRow = {
  id: string;
  number: string;
  contractor: string;
  period: string;
  status: InvoiceStatus;
  currency: string;
  total: string;
  outstanding?: string;
  dueDate: string | null;
};

const field = "h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm";

/** The admin invoice register. Filters are plain GET params so a filtered view can be linked. */
export function InvoiceRegister({
  rows,
  filters,
  tab,
  showOutstanding = false,
}: {
  rows: RegisterRow[];
  filters?: { q: string; status: string; month: string };
  tab: string;
  showOutstanding?: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      {filters ? (
        <form className="flex flex-wrap items-end gap-2" method="get">
          <input type="hidden" name="tab" value={tab} />
          <label className="grid gap-1 text-sm">
            Search
            <input name="q" defaultValue={filters.q} placeholder="Number or contractor" className={field} />
          </label>
          <label className="grid gap-1 text-sm">
            Status
            <select name="status" defaultValue={filters.status} className={field}>
              <option value="">Any</option>
              {Object.entries(INVOICE_STATUS_LABELS)
                .filter(([k]) => k !== "draft")
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Period
            <input type="month" name="month" defaultValue={filters.month} className={field} />
          </label>
          <button type="submit" className="h-8 rounded-lg border px-3 text-sm">
            Filter
          </button>
        </form>
      ) : null}
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No invoices.</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Contractor</TableHead>
                <TableHead>Period</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Due</TableHead>
                <TableHead className="text-right">{showOutstanding ? "Outstanding" : "Total"}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/finance/invoices/${r.id}`} className="underline">
                      {r.number}
                    </Link>
                  </TableCell>
                  <TableCell>{r.contractor}</TableCell>
                  <TableCell>{r.period}</TableCell>
                  <TableCell>{INVOICE_STATUS_LABELS[r.status]}</TableCell>
                  <TableCell>{r.dueDate ?? "—"}</TableCell>
                  <TableCell className="text-right">{formatMoney(showOutstanding ? (r.outstanding ?? r.total) : r.total, r.currency)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
