import { beforeEach, describe, expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({
  calls: [] as { bucket: string; paths: string[]; expiresIn: number }[],
  data: null as { path: string; signedUrl: string | null; error: string | null }[] | null,
  error: null as { message: string } | null,
  uploadCalls: [] as { bucket: string; path: string; options: unknown }[],
  uploadError: null as { message: string } | null,
  removeCalls: [] as { bucket: string; paths: string[] }[],
  removeError: null as { message: string } | null,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        createSignedUrls: (paths: string[], expiresIn: number) => {
          storage.calls.push({ bucket, paths, expiresIn });
          return Promise.resolve({ data: storage.data, error: storage.error });
        },
        upload: (path: string, _file: File, options: unknown) => {
          storage.uploadCalls.push({ bucket, path, options });
          return Promise.resolve({ data: null, error: storage.uploadError });
        },
        remove: (paths: string[]) => {
          storage.removeCalls.push({ bucket, paths });
          return Promise.resolve({ data: null, error: storage.removeError });
        },
      }),
    },
  },
}));

import {
  IMAGE_MAX_BYTES,
  ImageSigningError,
  ImageUploadError,
  removeImage,
  resolveImageUrls,
  uploadImage,
  validateImageFile,
} from "./images";

const userId = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  storage.calls.length = 0;
  storage.data = null;
  storage.error = null;
  storage.uploadCalls.length = 0;
  storage.uploadError = null;
  storage.removeCalls.length = 0;
  storage.removeError = null;
});

describe("resolveImageUrls", () => {
  it("signs storage paths and passes through existing HTTP URLs", async () => {
    storage.data = [{ path: "owner/photo.jpg", signedUrl: "https://signed.example/photo", error: null }];

    await expect(resolveImageUrls(["https://cdn.example/photo.jpg", "owner/photo.jpg"])).resolves.toEqual([
      "https://cdn.example/photo.jpg",
      "https://signed.example/photo",
    ]);
    expect(storage.calls).toEqual([
      {
        bucket: "parking-images",
        paths: ["owner/photo.jpg"],
        expiresIn: 60 * 60 * 6,
      },
    ]);
  });

  it("does not request signatures when every path is already a URL", async () => {
    await expect(resolveImageUrls(["https://cdn.example/a.jpg", "http://cdn.example/b.jpg"])).resolves.toEqual([
      "https://cdn.example/a.jpg",
      "http://cdn.example/b.jpg",
    ]);
    expect(storage.calls).toEqual([]);
  });

  it("throws an ImageSigningError when Supabase cannot create signed URLs", async () => {
    storage.error = { message: "storage unavailable" };

    await expect(resolveImageUrls(["owner/photo.jpg"])).rejects.toBeInstanceOf(ImageSigningError);
  });

  it("throws when no requested path can be signed", async () => {
    storage.data = [{ path: "owner/photo.jpg", signedUrl: null, error: "not found" }];

    await expect(resolveImageUrls(["owner/photo.jpg"])).rejects.toBeInstanceOf(ImageSigningError);
  });

  it("keeps the signed URLs that succeed and reports partial failures", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    storage.data = [
      { path: "owner/good.jpg", signedUrl: "https://signed.example/good", error: null },
      { path: "owner/missing.jpg", signedUrl: null, error: "not found" },
    ];

    await expect(resolveImageUrls(["owner/good.jpg", "owner/missing.jpg"])).resolves.toEqual([
      "https://signed.example/good",
    ]);
    expect(warn).toHaveBeenCalledWith("[images] 1 of 2 image link(s) could not be created.");
    warn.mockRestore();
  });
});

describe("validateImageFile", () => {
  it("accepts supported image types below the size limit", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp", "image/avif"]) {
      expect(validateImageFile(new File(["x"], "photo", { type }))).toBeNull();
    }
  });

  it("rejects unsupported types", () => {
    expect(validateImageFile(new File(["x"], "notes.txt", { type: "text/plain" }))).toMatch(/JPEG, PNG/i);
  });

  it("rejects empty files", () => {
    expect(validateImageFile(new File([], "empty.png", { type: "image/png" }))).toMatch(/empty/i);
  });

  it("rejects files above the size limit", () => {
    const file = new File(["x"], "big.png", { type: "image/png" });
    Object.defineProperty(file, "size", { value: IMAGE_MAX_BYTES + 1 });

    expect(validateImageFile(file)).toMatch(/smaller than 5 MB/i);
  });
});

describe("uploadImage", () => {
  it("uploads into the signed-in owner's folder and returns the stored path", async () => {
    const path = await uploadImage(userId, new File(["image"], "photo.png", { type: "image/png" }));

    expect(path).toMatch(new RegExp(`^${userId}/[0-9a-f-]+\\.png$`));
    expect(storage.uploadCalls).toHaveLength(1);
    expect(storage.uploadCalls[0]).toMatchObject({
      bucket: "parking-images",
      path,
      options: { contentType: "image/png" },
    });
  });

  it("wraps storage failures in an ImageUploadError", async () => {
    storage.uploadError = { message: "bucket full" };

    await expect(
      uploadImage(userId, new File(["image"], "photo.png", { type: "image/png" })),
    ).rejects.toBeInstanceOf(ImageUploadError);
  });

  it("rejects invalid files before requesting an upload", async () => {
    await expect(
      uploadImage(userId, new File(["notes"], "notes.txt", { type: "text/plain" })),
    ).rejects.toMatchObject({ name: "ImageUploadError", message: "Choose a JPEG, PNG, WebP or AVIF image." });
    expect(storage.uploadCalls).toEqual([]);
  });
});

describe("removeImage", () => {
  it("removes only the path the caller verified", async () => {
    await expect(removeImage("owner/unsaved.png")).resolves.toBeUndefined();

    expect(storage.removeCalls).toEqual([{ bucket: "parking-images", paths: ["owner/unsaved.png"] }]);
  });

  it("wraps storage failures in an ImageUploadError", async () => {
    storage.removeError = { message: "object not found" };

    await expect(removeImage("owner/unsaved.png")).rejects.toBeInstanceOf(ImageUploadError);
  });
});
