"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/auth/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export type DepartmentRow = { id: string; name: string; archivedAt: string | null };

type Props = {
  departments: DepartmentRow[];
  createAction: (prev: ActionResult | null, form: FormData) => Promise<ActionResult>;
  renameAction: (id: string, name: string) => Promise<ActionResult>;
  archiveAction: (id: string, archived: boolean) => Promise<ActionResult>;
};

export function DepartmentsTable({ departments, createAction, renameAction, archiveAction }: Props) {
  const [pending, startTransition] = useTransition();
  const [showArchived, setShowArchived] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [newName, setNewName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<DepartmentRow | null>(null);

  const archivedCount = departments.filter((d) => d.archivedAt).length;
  const visible = departments.filter((d) => showArchived || !d.archivedAt);

  function run(task: () => Promise<ActionResult>, success: string, onOk?: () => void) {
    startTransition(async () => {
      const result = await task();
      if (result.ok) {
        toast.success(success);
        onOk?.();
      } else {
        toast.error(result.error);
      }
    });
  }

  function saveRename(row: DepartmentRow) {
    const name = draft.trim();
    if (name === row.name) {
      setEditingId(null);
      return;
    }
    run(() => renameAction(row.id, name), "Department renamed", () => setEditingId(null));
  }

  function add(e: React.FormEvent) {
    e.preventDefault();
    setAddError(null);
    const fd = new FormData();
    fd.set("name", newName);
    startTransition(async () => {
      const result = await createAction(null, fd);
      if (result.ok) {
        toast.success("Department added");
        setNewName("");
      } else {
        setAddError(result.fieldErrors?.name ?? result.error);
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          {archivedCount} archived {archivedCount === 1 ? "department" : "departments"}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-pressed={showArchived}
          onClick={() => setShowArchived((v) => !v)}
        >
          {showArchived ? "Hide archived" : "Show archived"}
        </Button>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((row) => {
            const archived = !!row.archivedAt;
            const editing = editingId === row.id;
            return (
              <TableRow key={row.id}>
                <TableCell>
                  {editing ? (
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveRename(row);
                      }}
                    >
                      <Input
                        aria-label={`Rename ${row.name}`}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        disabled={pending}
                        autoFocus
                      />
                      <Button type="submit" size="sm" disabled={pending}>
                        Save
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                    </form>
                  ) : (
                    <span className={archived ? "text-muted-foreground" : undefined}>{row.name}</span>
                  )}
                </TableCell>
                <TableCell>{archived ? "Archived" : "Active"}</TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-2">
                    {!editing && !archived && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => {
                          setEditingId(row.id);
                          setDraft(row.name);
                        }}
                      >
                        Rename
                      </Button>
                    )}
                    {archived ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() =>
                          run(() => archiveAction(row.id, false), "Department restored")
                        }
                      >
                        Restore
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => setConfirming(row)}
                      >
                        Archive
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
          {visible.length === 0 && (
            <TableRow>
              <TableCell colSpan={3} className="text-muted-foreground">
                No departments yet.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      <form onSubmit={add} className="flex flex-col gap-2 sm:max-w-md">
        <div className="flex items-center gap-2">
          <Input
            aria-label="New department name"
            placeholder="New department name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            disabled={pending}
            aria-invalid={!!addError}
          />
          <Button type="submit" disabled={pending || newName.trim().length === 0}>
            Add department
          </Button>
        </div>
        {addError && (
          <p role="alert" className="text-sm text-destructive">
            {addError}
          </p>
        )}
      </form>

      <AlertDialog open={!!confirming} onOpenChange={(open) => !open && setConfirming(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Archive {confirming?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Archived departments can no longer be assigned to new employees. You can restore it at
              any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const row = confirming;
                setConfirming(null);
                if (row) run(() => archiveAction(row.id, true), "Department archived");
              }}
            >
              Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
