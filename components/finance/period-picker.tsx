/** Month picker as a plain GET form: no client JS needed. */
export function PeriodPicker({ months, value, tab }: { months: string[]; value: string; tab?: string }) {
  return (
    <form method="get" className="flex items-center gap-2">
      {tab ? <input type="hidden" name="tab" value={tab} /> : null}
      <label htmlFor="month" className="text-sm text-muted-foreground">
        Month
      </label>
      <select id="month" name="month" defaultValue={value} className="h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm">
        {months.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
      <button type="submit" className="h-8 rounded-lg border px-3 text-sm hover:bg-muted">
        View
      </button>
    </form>
  );
}
