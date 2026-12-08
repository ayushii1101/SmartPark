import { useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import {
  createSpace,
  deleteSpace,
  ownerErrorMessage,
  renameSpace,
  setSpaceStatus,
  validateSpaceNumber,
} from "@/lib/owner";
import type { Listing, Space } from "@/lib/types";

export type SpaceManagerProps = {
  listing: Listing;
  spaces: Space[];
  onChanged?: () => void | Promise<void>;
};

function spaceLabel(space: Space) {
  return `Space ${space.space_number}`;
}

export function SpaceManager({ listing, spaces, onChanged }: SpaceManagerProps) {
  const [newNumber, setNewNumber] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const atCapacity = spaces.length >= listing.capacity;
  const overCapacity = spaces.length > listing.capacity;
  const remaining = Math.max(0, listing.capacity - spaces.length);

  async function refresh() {
    await onChanged?.();
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAddError(null);
    setActionError(null);
    setNotice(null);

    const duplicate = validateSpaceNumber(
      newNumber,
      spaces.map((space) => space.space_number),
    );
    if (duplicate) {
      setAddError(duplicate);
      return;
    }
    if (atCapacity) {
      setAddError(
        `This listing already has ${spaces.length} of ${listing.capacity} space${listing.capacity === 1 ? "" : "s"}. Increase the listing capacity before adding another space.`,
      );
      return;
    }

    setBusy("add");
    try {
      const created = await createSpace({
        listingId: listing.id,
        spaceNumber: newNumber,
        capacity: listing.capacity,
      });
      setNewNumber("");
      setNotice(`${spaceLabel(created)} added.`);
      await refresh();
    } catch (error) {
      setAddError(ownerErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  function startRename(space: Space) {
    setEditingId(space.id);
    setEditValue(space.space_number);
    setEditError(null);
    setActionError(null);
    setNotice(null);
    setConfirmDeleteId(null);
  }

  function cancelRename() {
    setEditingId(null);
    setEditValue("");
    setEditError(null);
  }

  async function handleRename(event: FormEvent<HTMLFormElement>, space: Space) {
    event.preventDefault();
    setEditError(null);
    setActionError(null);
    setNotice(null);

    const duplicate = validateSpaceNumber(
      editValue,
      spaces.filter((candidate) => candidate.id !== space.id).map((candidate) => candidate.space_number),
    );
    if (duplicate) {
      setEditError(duplicate);
      return;
    }

    setBusy(`rename:${space.id}`);
    try {
      const updated = await renameSpace({ spaceId: space.id, spaceNumber: editValue });
      setEditingId(null);
      setEditValue("");
      setNotice(`${spaceLabel(updated)} renamed.`);
      await refresh();
    } catch (error) {
      setEditError(ownerErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleToggleStatus(space: Space) {
    setActionError(null);
    setNotice(null);
    const nextStatus = space.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setBusy(`status:${space.id}`);
    try {
      const updated = await setSpaceStatus({ spaceId: space.id, status: nextStatus });
      setNotice(`${spaceLabel(updated)} is now ${updated.status.toLowerCase()}.`);
      await refresh();
    } catch (error) {
      setActionError(ownerErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(space: Space) {
    setActionError(null);
    setNotice(null);
    setBusy(`delete:${space.id}`);
    try {
      await deleteSpace(space.id);
      setConfirmDeleteId(null);
      setNotice(`${spaceLabel(space)} deleted.`);
      await refresh();
    } catch (error) {
      setActionError(ownerErrorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card-surface space-y-5 p-6" aria-labelledby="spaces-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="spaces-heading" className="text-lg font-bold text-navy">
            Parking spaces
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {spaces.length} of {listing.capacity} space{listing.capacity === 1 ? "" : "s"} created.
            {overCapacity
              ? " The listing capacity is lower than the number of spaces. Update the listing capacity to match before adding more."
              : remaining > 0
                ? ` You can still add ${remaining}.`
                : " The listing is at capacity."}
          </p>
        </div>
        <span
          className={
            overCapacity
              ? "rounded-full bg-warning-soft px-2.5 py-1 text-xs font-semibold text-warning"
              : "rounded-full bg-success-soft px-2.5 py-1 text-xs font-semibold text-success"
          }
        >
          {overCapacity ? "Capacity mismatch" : "Capacity set"}
        </span>
      </div>

      {overCapacity && (
        <div role="alert" className="flex gap-2 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span>
            Capacity mismatch: {spaces.length} spaces exist but capacity is {listing.capacity}. This cannot be fixed by
            deleting spaces if they have bookings. Increase the capacity on the listing form instead.
          </span>
        </div>
      )}

      {notice && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-success/40 bg-success-soft px-4 py-3 text-sm">
          <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
          <span>{notice}</span>
        </div>
      )}

      {actionError && (
        <div role="alert" className="flex gap-2 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <span>{actionError}</span>
        </div>
      )}

      <form onSubmit={handleAdd} className="space-y-2 rounded-xl bg-soft p-4" noValidate>
        <Label htmlFor="new-space-number">Add a parking space</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="new-space-number"
            value={newNumber}
            placeholder="e.g. A12"
            aria-invalid={Boolean(addError)}
            aria-describedby={addError ? "new-space-error" : undefined}
            disabled={busy === "add"}
            onChange={(event) => {
              setNewNumber(event.target.value);
              setAddError(null);
            }}
          />
          <Button type="submit" disabled={atCapacity || busy === "add"}>
            {busy === "add" ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />}
            Add space
          </Button>
        </div>
        {addError && (
          <p id="new-space-error" role="alert" className="text-sm font-medium text-destructive">
            {addError}
          </p>
        )}
        {atCapacity && !overCapacity && (
          <p className="text-xs text-muted-foreground">
            All {listing.capacity} spaces are created. Increase the listing capacity to add another space.
          </p>
        )}
      </form>

      {spaces.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          No parking spaces yet. Add the first one so customers can book this listing.
        </p>
      ) : (
        <ul className="divide-y">
          {spaces.map((space) => {
            const editing = editingId === space.id;
            const confirmingDelete = confirmDeleteId === space.id;
            const statusBusy = busy === `status:${space.id}`;

            return (
              <li key={space.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-3">
                  {editing ? (
                    <form
                      onSubmit={(event) => void handleRename(event, space)}
                      className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center"
                      noValidate
                    >
                      <Label htmlFor={`rename-${space.id}`} className="sr-only">
                        Space number
                      </Label>
                      <Input
                        id={`rename-${space.id}`}
                        value={editValue}
                        aria-invalid={Boolean(editError)}
                        aria-describedby={editError ? `rename-error-${space.id}` : undefined}
                        disabled={busy === `rename:${space.id}`}
                        onChange={(event) => {
                          setEditValue(event.target.value);
                          setEditError(null);
                        }}
                      />
                      <div className="flex gap-2">
                        <Button type="submit" size="sm" disabled={busy === `rename:${space.id}`}>
                          {busy === `rename:${space.id}` ? (
                            <Loader2 className="animate-spin" aria-hidden />
                          ) : null}
                          Save
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={cancelRename}>
                          Cancel
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <span className="font-semibold">{spaceLabel(space)}</span>
                      <StatusBadge status={space.status} />
                      <div className="ml-auto flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Rename ${spaceLabel(space)}`}
                          disabled={busy !== null}
                          onClick={() => startRename(space)}
                        >
                          <Pencil aria-hidden /> Rename
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={statusBusy || busy === "add"}
                          onClick={() => void handleToggleStatus(space)}
                        >
                          {statusBusy ? <Loader2 className="animate-spin" aria-hidden /> : null}
                          {space.status === "ACTIVE" ? "Deactivate" : "Activate"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          aria-label={`Delete ${spaceLabel(space)}`}
                          disabled={busy !== null}
                          onClick={() => {
                            setConfirmDeleteId(space.id);
                            setActionError(null);
                            setNotice(null);
                          }}
                        >
                          <Trash2 aria-hidden /> Delete
                        </Button>
                      </div>
                    </>
                  )}
                </div>

                {editing && editError && (
                  <p
                    id={`rename-error-${space.id}`}
                    role="alert"
                    className="text-sm font-medium text-destructive"
                  >
                    {editError}
                  </p>
                )}

                {confirmingDelete && (
                  <div className="flex flex-col gap-3 rounded-xl border border-destructive/40 bg-danger-soft p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                    <p>
                      Delete {spaceLabel(space)}? This cannot be undone. Spaces with booking records cannot be
                      deleted, because that would erase booking history.
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={busy === `delete:${space.id}`}
                        onClick={() => void handleDelete(space)}
                      >
                        {busy === `delete:${space.id}` ? <Loader2 className="animate-spin" aria-hidden /> : null}
                        Delete space
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy === `delete:${space.id}`}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-xs text-muted-foreground">
        Deactivation is blocked while a space has upcoming PENDING or CONFIRMED bookings. Deletion is blocked whenever
        any booking record references the space.
      </p>
    </section>
  );
}
