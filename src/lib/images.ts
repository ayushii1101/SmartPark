import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const IMAGE_BUCKET = "parking-images";

export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;

const HTTP_URL_RE = /^https?:\/\//i;

export class ImageSigningError extends Error {
  constructor(message = "Could not create image links. Please try again.") {
    super(message);
    this.name = "ImageSigningError";
  }
}

export class ImageUploadError extends Error {
  constructor(message = "The image could not be uploaded. Please try again.") {
    super(message);
    this.name = "ImageUploadError";
  }
}

/** Client-side guard mirroring what the private bucket should accept. */
export function validateImageFile(file: File): string | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return "Choose a JPEG, PNG, WebP or AVIF image.";
  }
  if (file.size <= 0) return "That image file is empty.";
  if (file.size > IMAGE_MAX_BYTES) return "Choose an image smaller than 5 MB.";
  return null;
}

/** Images live in a private bucket; resolve stored paths to signed URLs (paths that are already URLs pass through). */
export async function resolveImageUrls(paths: string[]): Promise<string[]> {
  const toSign = [...new Set(paths.filter((p) => !HTTP_URL_RE.test(p)))];
  const signed: Record<string, string> = {};
  let failed = 0;
  if (toSign.length) {
    const { data, error } = await supabase.storage.from(IMAGE_BUCKET).createSignedUrls(toSign, 60 * 60 * 6);
    if (error) throw new ImageSigningError(error.message || undefined);
    if (data) {
      data.forEach((d) => {
        if (d.path && d.signedUrl) signed[d.path] = d.signedUrl;
        else failed += 1;
      });
    } else {
      failed = toSign.length;
    }
  }
  const urls = paths.map((p) => (HTTP_URL_RE.test(p) ? p : signed[p])).filter((p): p is string => Boolean(p));
  if (toSign.length && urls.length === 0) throw new ImageSigningError();
  if (failed) console.warn(`[images] ${failed} of ${toSign.length} image link(s) could not be created.`);
  return urls;
}

export function useImageUrls(paths: string[] | null | undefined) {
  const list = paths ?? [];
  return useQuery({
    queryKey: ["image-urls", list],
    queryFn: () => resolveImageUrls(list),
    enabled: list.length > 0,
    staleTime: 1000 * 60 * 60,
    retry: 1,
  });
}

export async function uploadImage(userId: string, file: File): Promise<string> {
  const problem = validateImageFile(file);
  if (problem) throw new ImageUploadError(problem);

  const ext = file.name.split(".").pop() ?? "jpg";
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, file, {
    contentType: file.type,
  });
  if (error) throw new ImageUploadError(error.message || undefined);
  return path;
}

/**
 * Remove an object only after the caller has established that it belongs to the
 * signed-in owner and is not referenced by a saved listing (for example, a new
 * upload that was removed before saving).
 */
export async function removeImage(path: string): Promise<void> {
  const { error } = await supabase.storage.from(IMAGE_BUCKET).remove([path]);
  if (error) throw new ImageUploadError(error.message || "The image could not be removed.");
}
