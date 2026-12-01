"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { format, parseISO } from "date-fns";
import { SearchIcon } from "lucide-react";
import { StatusBadge } from "@/components/employees/status-badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AccountStatus } from "@/lib/auth/guards";
import { STATUS_LABELS } from "@/lib/employees/labels";
import { terms } from "@/lib/terms";
import type { EmployeeListRow } from "@/lib/employees/queries";

// The browser URL is portal-relative: the proxy rewrites this host to /admin/*.
const DIRECTORY_PATH = "/employees";
const SEARCH_DEBOUNCE_MS = 300;
const ALL_ACTIVE = "default";
const ALL_DEPARTMENTS = "all";
const ALL_TYPES = "all";
const TYPE_OPTIONS = [
  { value: ALL_TYPES, label: "All" },
  { value: "employee", label: terms("employee").people },
  { value: "contractor", label: terms("contractor").people },
];

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: ALL_ACTIVE, label: "All active" },
  ...(Object.keys(STATUS_LABELS) as AccountStatus[]).map((s) => ({ value: s, label: STATUS_LABELS[s] })),
];

type Props = {
  employees: EmployeeListRow[];
  departments: { id: string; name: string; archived: boolean }[];
};

function formatDate(isoDate: string): string {
  return format(parseISO(isoDate), "d MMM yyyy");
}

export function EmployeeTable({ employees, departments }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const status = searchParams.get("status") ?? ALL_ACTIVE;
  const departmentId = searchParams.get("department") ?? ALL_DEPARTMENTS;
  const type = searchParams.get("type") ?? ALL_TYPES;

  function navigate(changes: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) params.set(key, value);
      else params.delete(key);
    }
    const qs = params.toString();
    startTransition(() => router.replace(qs ? `${DIRECTORY_PATH}?${qs}` : DIRECTORY_PATH, { scroll: false }));
  }

  function onSearchChange(value: string) {
    setQ(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => navigate({ q: value.trim() || null }), SEARCH_DEBOUNCE_MS);
  }

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative sm:max-w-xs sm:flex-1">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Search people"
            placeholder="Search name, username, ID or job title"
            className="pl-8"
            value={q}
            maxLength={100}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
        <Select value={type} onValueChange={(v) => v && navigate({ type: v === ALL_TYPES ? null : v })}>
          <SelectTrigger aria-label="Type" className="sm:w-36">
            <SelectValue>{(v: string) => TYPE_OPTIONS.find((o) => o.value === v)?.label ?? "All"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {TYPE_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={status}
          onValueChange={(v) => v && navigate({ status: v === ALL_ACTIVE ? null : v })}
        >
          <SelectTrigger aria-label="Status" className="sm:w-40">
            <SelectValue>
              {(v: string) => STATUS_OPTIONS.find((o) => o.value === v)?.label ?? "All active"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={departmentId}
          onValueChange={(v) => v && navigate({ department: v === ALL_DEPARTMENTS ? null : v })}
        >
          <SelectTrigger aria-label="Department" className="sm:w-48">
            <SelectValue>
              {(v: string) => departments.find((d) => d.id === v)?.name ?? "All departments"}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_DEPARTMENTS}>All departments</SelectItem>
            {departments.map((d) => (
              <SelectItem key={d.id} value={d.id}>
                {d.archived ? `${d.name} (archived)` : d.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div aria-busy={pending} className={pending ? "opacity-60 transition-opacity" : undefined}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>ID</TableHead>
              <TableHead>Job title</TableHead>
              <TableHead>Department</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Start date</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {employees.map((e) => (
              <TableRow key={e.id}>
                <TableCell>
                  <Link
                    href={`${DIRECTORY_PATH}/${e.id}`}
                    className="font-medium underline-offset-4 outline-none hover:underline focus-visible:underline"
                  >
                    {e.fullName}
                  </Link>
                  {e.preferredName && e.preferredName !== e.fullName ? (
                    <span className="ml-2 text-muted-foreground">{e.preferredName}</span>
                  ) : null}
                </TableCell>
                <TableCell className="font-mono text-xs">{e.employeeCode}</TableCell>
                <TableCell>{e.jobTitle}</TableCell>
                <TableCell>{e.departmentName ?? "—"}</TableCell>
                <TableCell>
                  <StatusBadge status={e.status} />
                </TableCell>
                <TableCell className="tabular-nums">{formatDate(e.startDate)}</TableCell>
              </TableRow>
            ))}
            {employees.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">
                  No people match these filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
