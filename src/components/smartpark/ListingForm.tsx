import { useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, CheckCircle2, ImagePlus, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge } from "@/components/smartpark/StatusBadge";
import { ParkingImage } from "@/components/smartpark/ParkingCard";
import { LocationPicker } from "@/components/smartpark/LocationPicker";
import {
  ACCEPTED_IMAGE_TYPES,
  removeImage as removeStoredImage,
  uploadImage,
  validateImageFile,
} from "@/lib/images";
import {
  LISTING_STATUS_LABEL,
  createListing,
  emptyListingFormValues,
  listingToFormValues,
  ownerErrorMessage,
  updateListing,
  validateListingForm,
  type ListingFieldErrors,
  type ListingFormValues,
} from "@/lib/owner";
import { AMENITIES, PRICE_UNITS, VEHICLE_TYPES, unitLabel, vehicleLabel } from "@/lib/types";
import type { Listing } from "@/lib/types";
import { cn } from "@/lib/utils";

const selectCls =
  "h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm focus-visible:outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15";

export type ListingFormProps = {
  mode: "create" | "edit";
  ownerId: string;
  listing?: Listing;
  existingSpaceCount?: number | undefined;
  onSaved?: (listing: Listing) => void;
};

function fieldError(errors: ListingFieldErrors, key: keyof ListingFieldErrors) {
  return errors[key] ? (
    <p id={`${key}-error`} className="text-sm font-medium text-destructive">
      {errors[key]}
    </p>
  ) : null;
}

export function ListingForm({
  mode,
  ownerId,
  listing,
  existingSpaceCount,
  onSaved,
}: ListingFormProps) {
  const [values, setValues] = useState<ListingFormValues>(() =>
    listing ? listingToFormValues(listing) : emptyListingFormValues(),
  );
  const [errors, setErrors] = useState<ListingFieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Listing | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedFiles, setFailedFiles] = useState<File[]>([]);
  const [newlyUploaded, setNewlyUploaded] = useState<Set<string>>(() => new Set());
  const [removingPath, setRemovingPath] = useState<string | null>(null);
  const submittingRef = useRef(false);

  function setField<K extends keyof ListingFormValues>(key: K, value: ListingFormValues[K]) {
    setValues((previous) => ({ ...previous, [key]: value }));
    setErrors((previous) => {
      const next = { ...previous };
      delete next[key as keyof ListingFieldErrors];
      return next;
    });
    setSaveError(null);
  }

  function toggleAmenity(amenity: string) {
    setValues((previous) => ({
      ...previous,
      amenities: previous.amenities.includes(amenity)
        ? previous.amenities.filter((value) => value !== amenity)
        : [...previous.amenities, amenity],
    }));
    setSaveError(null);
  }

  async function uploadFiles(files: File[]) {
    if (files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    setFailedFiles([]);
    const problems: string[] = [];
    const failures: File[] = [];

    for (const file of files) {
      const problem = validateImageFile(file);
      if (problem) {
        problems.push(`${file.name}: ${problem}`);
        failures.push(file);
        continue;
      }
      try {
        const path = await uploadImage(ownerId, file);
        setValues((previous) => ({ ...previous, images: [...previous.images, path] }));
        setNewlyUploaded((previous) => new Set(previous).add(path));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Upload failed.";
        problems.push(`${file.name}: ${message}`);
        failures.push(file);
      }
    }

    setFailedFiles(failures);
    if (problems.length > 0) setUploadError(problems.join(" "));
    setUploading(false);
  }

  async function handleFiles(fileList: FileList | null) {
    if (!fileList) return;
    await uploadFiles(Array.from(fileList));
  }

  async function handleRemoveImage(path: string) {
    setUploadError(null);
    // Existing saved files are only detached from this listing. Files uploaded in
    // this editing session are safe to delete because they are not referenced yet.
    const referencedBySavedListing = (listing?.images ?? []).includes(path);
    if (newlyUploaded.has(path) && !referencedBySavedListing) {
      setRemovingPath(path);
      try {
        await removeStoredImage(path);
        setNewlyUploaded((previous) => {
          const next = new Set(previous);
          next.delete(path);
          return next;
        });
      } catch (error) {
        setUploadError(error instanceof Error ? error.message : "The image could not be removed.");
        setRemovingPath(null);
        return;
      }
      setRemovingPath(null);
    }
    setValues((previous) => ({ ...previous, images: previous.images.filter((image) => image !== path) }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;

    setSaveError(null);
    setSaved(null);
    const nextErrors = validateListingForm(values, {
      existingSpaceCount: mode === "edit" ? existingSpaceCount : undefined,
    });
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    submittingRef.current = true;
    setSaving(true);
    try {
      const row =
        mode === "create"
          ? await createListing(ownerId, values)
          : await updateListing({
              ownerId,
              listingId: listing?.id ?? "",
              values,
              existingSpaceCount,
            });
      setSaved(row);
      setNewlyUploaded(new Set());
      onSaved?.(row);
    } catch (error) {
      setSaveError(ownerErrorMessage(error));
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  if (mode === "create" && saved) {
    return (
      <div className="card-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid size-11 place-items-center rounded-2xl bg-success-soft text-success">
            <CheckCircle2 className="size-6" aria-hidden />
          </span>
          <div>
            <h2 className="text-xl font-extrabold text-navy">Listing created</h2>
            <p className="text-sm text-muted-foreground">
              Your listing is now visible to customers.
            </p>
          </div>
          <StatusBadge
            status={saved.status}
            label={LISTING_STATUS_LABEL[saved.status]}
            className="ml-auto"
          />
        </div>

        <dl className="mt-6 space-y-3 border-t pt-6 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Listing</dt>
            <dd className="text-right font-semibold">{saved.title}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Status</dt>
            <dd className="text-right font-semibold">{LISTING_STATUS_LABEL[saved.status]}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Listing ID</dt>
            <dd className="break-all text-right font-mono text-xs font-semibold">{saved.id}</dd>
          </div>
        </dl>

        <p className="mt-4 text-sm text-muted-foreground">
          Your listing is now visible to customers. Add at least one parking space so it is ready to
          book.
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button asChild className="sm:flex-1">
            <Link to="/owner/listings/$id" params={{ id: saved.id }}>
              Add parking spaces
            </Link>
          </Button>
          <Button asChild variant="outline" className="sm:flex-1">
            <Link to="/owner">Back to owner dashboard</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      {saved && (
        <div role="status" className="rounded-xl border border-success/40 bg-success-soft px-4 py-3 text-sm">
          <p className="flex items-center gap-2 font-semibold text-success">
            <CheckCircle2 className="size-4" aria-hidden /> Changes saved
          </p>
          <p className="mt-1 text-muted-foreground">
            Current status: <strong>{LISTING_STATUS_LABEL[saved.status]}</strong>.
          </p>
        </div>
      )}

      {mode === "edit" && listing && (
        <div className="card-surface flex flex-wrap items-center gap-3 p-4 text-sm">
          <span className="font-semibold">Current status</span>
          <StatusBadge status={listing.status} label={LISTING_STATUS_LABEL[listing.status]} />
          <span className="text-muted-foreground">
            {listing.status === "APPROVED"
              ? "This listing is visible to customers. Editing details does not change its status."
              : "This listing is hidden from customers. Use Publish listing on the owner dashboard to make it public."}
          </span>
        </div>
      )}

      <section className="card-surface space-y-4 p-6">
        <h2 className="text-lg font-bold text-navy">Listing details</h2>

        <div className="space-y-2">
          <Label htmlFor="listing-title">Title</Label>
          <Input
            id="listing-title"
            value={values.title}
            aria-invalid={Boolean(errors.title)}
            aria-describedby={errors.title ? "title-error" : undefined}
            onChange={(event) => setField("title", event.target.value)}
          />
          {fieldError(errors, "title")}
        </div>

        <div className="space-y-2">
          <Label htmlFor="listing-description">Description</Label>
          <Textarea
            id="listing-description"
            rows={4}
            value={values.description}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={errors.description ? "description-error" : undefined}
            onChange={(event) => setField("description", event.target.value)}
          />
          {fieldError(errors, "description")}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="listing-address">Street address</Label>
            <Input
              id="listing-address"
              value={values.address}
              aria-invalid={Boolean(errors.address)}
              aria-describedby={errors.address ? "address-error" : undefined}
              onChange={(event) => setField("address", event.target.value)}
            />
            {fieldError(errors, "address")}
          </div>
          <div className="space-y-2">
            <Label htmlFor="listing-city">City</Label>
            <Input
              id="listing-city"
              value={values.city}
              aria-invalid={Boolean(errors.city)}
              aria-describedby={errors.city ? "city-error" : undefined}
              onChange={(event) => setField("city", event.target.value)}
            />
            {fieldError(errors, "city")}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="listing-latitude">Latitude (optional)</Label>
            <Input
              id="listing-latitude"
              inputMode="decimal"
              value={values.latitude}
              aria-invalid={Boolean(errors.latitude)}
              aria-describedby={errors.latitude ? "latitude-error" : undefined}
              onChange={(event) => setField("latitude", event.target.value)}
            />
            {fieldError(errors, "latitude")}
          </div>
          <div className="space-y-2">
            <Label htmlFor="listing-longitude">Longitude (optional)</Label>
            <Input
              id="listing-longitude"
              inputMode="decimal"
              value={values.longitude}
              aria-invalid={Boolean(errors.longitude)}
              aria-describedby={errors.longitude ? "longitude-error" : undefined}
              onChange={(event) => setField("longitude", event.target.value)}
            />
            {fieldError(errors, "longitude")}
          </div>
        </div>

        <div className="space-y-3 border-t pt-4">
          <div>
            <h3 className="font-semibold text-navy">Map location</h3>
            <p className="text-sm text-muted-foreground">
              Find the parking space on the map to fill in the optional coordinates.
            </p>
          </div>
          <LocationPicker
            latitude={values.latitude}
            longitude={values.longitude}
            onChange={(latitude, longitude) => {
              setField("latitude", latitude);
              setField("longitude", longitude);
            }}
          />
        </div>
      </section>

      <section className="card-surface space-y-4 p-6">
        <h2 className="text-lg font-bold text-navy">Price and capacity</h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="listing-vehicle">Vehicle type</Label>
            <select
              id="listing-vehicle"
              className={selectCls}
              value={values.vehicleType}
              aria-invalid={Boolean(errors.vehicleType)}
              onChange={(event) => setField("vehicleType", event.target.value as ListingFormValues["vehicleType"])}
            >
              {VEHICLE_TYPES.map((vehicle) => (
                <option key={vehicle} value={vehicle}>
                  {vehicleLabel[vehicle]}
                </option>
              ))}
            </select>
            {fieldError(errors, "vehicleType")}
          </div>

          <div className="space-y-2">
            <Label htmlFor="listing-capacity">Capacity (number of spaces)</Label>
            <Input
              id="listing-capacity"
              type="number"
              min={1}
              step={1}
              value={values.capacity}
              aria-invalid={Boolean(errors.capacity)}
              aria-describedby={errors.capacity ? "capacity-error" : undefined}
              onChange={(event) => setField("capacity", event.target.value)}
            />
            {fieldError(errors, "capacity")}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="listing-price">Price (₹)</Label>
            <Input
              id="listing-price"
              type="number"
              min={0}
              step="0.01"
              value={values.price}
              aria-invalid={Boolean(errors.price)}
              aria-describedby={errors.price ? "price-error" : undefined}
              onChange={(event) => setField("price", event.target.value)}
            />
            {fieldError(errors, "price")}
          </div>
          <div className="space-y-2">
            <Label htmlFor="listing-price-unit">Pricing unit</Label>
            <select
              id="listing-price-unit"
              className={selectCls}
              value={values.priceUnit}
              aria-invalid={Boolean(errors.priceUnit)}
              onChange={(event) => setField("priceUnit", event.target.value as ListingFormValues["priceUnit"])}
            >
              {PRICE_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  Per {unitLabel[unit]}
                </option>
              ))}
            </select>
            {fieldError(errors, "priceUnit")}
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          The database requires a price of 0 or more and a capacity of at least 1. Your capacity cannot be lower
          than the number of spaces you have already created.
        </p>
      </section>

      <section className="card-surface space-y-4 p-6">
        <h2 className="text-lg font-bold text-navy">Amenities</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {AMENITIES.map((amenity) => (
            <label key={amenity} htmlFor={`amenity-${amenity}`} className="flex items-center gap-2 text-sm">
              <input
                id={`amenity-${amenity}`}
                type="checkbox"
                className="size-4 accent-primary"
                checked={values.amenities.includes(amenity)}
                onChange={() => toggleAmenity(amenity)}
              />
              {amenity}
            </label>
          ))}
        </div>
      </section>

      <section className="card-surface space-y-4 p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-navy">Photos</h2>
            <p className="text-sm text-muted-foreground">
              JPEG, PNG, WebP or AVIF, up to 5 MB each. Photos are stored privately and shown with signed links.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="listing-images" className="flex items-center gap-2">
              <ImagePlus className="size-4" aria-hidden /> Add photos
            </Label>
            <Input
              id="listing-images"
              type="file"
              multiple
              accept={ACCEPTED_IMAGE_TYPES.join(",")}
              disabled={uploading}
              onChange={(event) => {
                void handleFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </div>
        </div>

        {uploading && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Uploading…
          </p>
        )}

        {uploadError && (
          <div role="alert" className="rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm">
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
              <span>{uploadError}</span>
            </p>
            {failedFiles.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-3"
                disabled={uploading}
                onClick={() => void uploadFiles(failedFiles)}
              >
                Retry failed upload{failedFiles.length === 1 ? "" : "s"}
              </Button>
            )}
          </div>
        )}

        {values.images.length === 0 ? (
          <p className="rounded-xl bg-soft px-4 py-6 text-center text-sm text-muted-foreground">
            No photos added yet.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-3">
            {values.images.map((path, index) => (
              <li key={path} className="relative overflow-hidden rounded-xl border">
                <ParkingImage paths={[path]} alt={`Listing photo ${index + 1}`} className="aspect-[4/3] w-full object-cover" />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`Remove photo ${index + 1}`}
                  className="absolute right-2 top-2 size-8 p-0"
                  disabled={removingPath === path}
                  onClick={() => void handleRemoveImage(path)}
                >
                  {removingPath === path ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <X className="size-4" aria-hidden />}
                </Button>
              </li>
            ))}
          </ul>
        )}

        <p className="text-xs text-muted-foreground">
          Removing a saved photo detaches it from this listing but keeps the stored file. New uploads are only
          deleted when you remove them before saving.
        </p>
      </section>

      {saveError && (
        <div role="alert" className="flex gap-2 rounded-xl border border-destructive/40 bg-danger-soft px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <span>{saveError}</span>
        </div>
      )}

      <div className={cn("flex flex-col gap-3 sm:flex-row", mode === "create" && "sm:justify-end")}>
        <Button asChild variant="outline" className="sm:flex-1">
          <Link to="/owner">Cancel</Link>
        </Button>
        <Button type="submit" className="sm:flex-1" disabled={saving || uploading}>
          {saving ? (
            <>
              <Loader2 className="animate-spin" aria-hidden /> {mode === "create" ? "Creating…" : "Saving…"}
            </>
          ) : mode === "create" ? (
            "Create listing"
          ) : (
            "Save changes"
          )}
        </Button>
      </div>
    </form>
  );
}
