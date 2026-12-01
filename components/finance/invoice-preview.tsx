import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/finance/fees";
import { NO_TAX_NOTE } from "@/lib/finance/invoices";

type Line = { id?: string; kind: string; description: string; hours: string | null; rate: string | null; amount: string };

// Display only: drops trailing zeros of a 4-dp decimal string.
const trim = (v: string) => v.replace(/(\.\d\d\d*?)0+$/, "$1");

/** An invoice's lines and total, as SQL decimal strings. Used for the contractor's preview and the admin detail. */
export function InvoicePreview({ currency, total, lines, amountDue }: { currency: string; total: string; lines: Line[]; amountDue?: string }) {
  const money = (a: string) => formatMoney(a, currency);
  return (
    <div className="flex flex-col gap-2" data-testid="invoice-preview">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Hours</TableHead>
              <TableHead className="text-right">Rate</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l, i) => (
              <TableRow key={l.id ?? i}>
                <TableCell className="whitespace-normal">{l.kind === "reimbursement" ? `Reimbursement: ${l.description}` : l.description}</TableCell>
                <TableCell className="text-right">{l.hours ? trim(l.hours) : "—"}</TableCell>
                <TableCell className="text-right">{l.rate ? trim(l.rate) : "—"}</TableCell>
                <TableCell className="text-right">{money(l.amount)}</TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell colSpan={3} className="font-semibold">Total</TableCell>
              <TableCell className="text-right font-semibold" data-testid="invoice-total">{money(total)}</TableCell>
            </TableRow>
            {amountDue !== undefined && amountDue !== total ? (
              <TableRow>
                <TableCell colSpan={3}>Amount due after adjustments</TableCell>
                <TableCell className="text-right">{money(amountDue)}</TableCell>
              </TableRow>
            ) : null}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">{NO_TAX_NOTE}</p>
    </div>
  );
}
