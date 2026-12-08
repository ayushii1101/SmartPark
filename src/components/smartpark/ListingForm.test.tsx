import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Listing } from "@/lib/types";

const createListingMock = vi.hoisted(() => vi.fn());
const updateListingMock = vi.hoisted(() => vi.fn());
const uploadImageMock = vi.hoisted(() => vi.fn());
const removeImageMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/owner", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/owner")>();
  return {
    ...actual,
    createListing: createListingMock,
    updateListing: updateListingMock,
  };
});

vi.mock("@/lib/images", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/images")>();
  return {
    ...actual,
    uploadImage: uploadImageMock,
    removeImage: removeImageMock,
  };
});

vi.mock("@/components/smartpark/ParkingCard", () => ({
  ParkingImage: ({ alt }: { alt: string }) => <div role="img" aria-label={alt} />,
}));

vi.mock("@/components/smartpark/LocationPicker", () => ({
  LocationPicker: () => <div data-testid="location-picker" />,
}));

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  params?: { id: string };
  children?: ReactNode;
};

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, params, children, ...rest }: LinkProps) => (
    <a href={to.replace("$id", params?.id ?? "")} {...rest}>
      {children}
    </a>
  ),
}));

import { ListingForm } from "./ListingForm";

const ownerId = "11111111-1111-4111-8111-111111111111";
const listingId = "22222222-2222-4222-8222-222222222222";

const listing: Listing = {
  id: listingId,
  owner_id: ownerId,
  title: "Marine Drive Parking",
  description: "Covered parking",
  address: "Marine Drive",
  city: "Mumbai",
  latitude: null,
  longitude: null,
  vehicle_type: "CAR",
  price: 50,
  price_unit: "HOUR",
  capacity: 2,
  amenities: ["CCTV"],
  images: [],
  status: "APPROVED",
  created_at: "2026-01-01T00:00:00Z",
};

function renderForm(props: Partial<Parameters<typeof ListingForm>[0]> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ListingForm mode="create" ownerId={ownerId} {...props} />
    </QueryClientProvider>,
  );
}

function fillValidForm() {
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Marine Drive Parking" } });
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Covered parking" } });
  fireEvent.change(screen.getByLabelText("Street address"), { target: { value: "Marine Drive" } });
  fireEvent.change(screen.getByLabelText("City"), { target: { value: "Mumbai" } });
  fireEvent.change(screen.getByLabelText("Price (₹)"), { target: { value: "50" } });
  fireEvent.change(screen.getByLabelText("Capacity (number of spaces)"), { target: { value: "2" } });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ListingForm validation", () => {
  it("blocks an empty create form without calling the database", () => {
    renderForm();

    fireEvent.click(screen.getByRole("button", { name: /create listing/i }));

    expect(screen.getByText("Enter a listing title.")).toBeInTheDocument();
    expect(screen.getByText("Enter the street address.")).toBeInTheDocument();
    expect(screen.getByText("Enter the city.")).toBeInTheDocument();
    expect(screen.getByText("Enter a price.")).toBeInTheDocument();
    expect(createListingMock).not.toHaveBeenCalled();
  });

  it("cannot reduce capacity below the spaces already created", () => {
    renderForm({ mode: "edit", listing, existingSpaceCount: 3 });

    fireEvent.change(screen.getByLabelText("Capacity (number of spaces)"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(
      screen.getByText("Capacity cannot be lower than the 3 spaces already created."),
    ).toBeInTheDocument();
    expect(updateListingMock).not.toHaveBeenCalled();
  });
});

describe("ListingForm create flow", () => {
  it("saves and displays the published status returned by the database", async () => {
    createListingMock.mockResolvedValue({ ...listing, status: "APPROVED" });
    renderForm();

    fillValidForm();
    fireEvent.click(screen.getByRole("button", { name: /create listing/i }));

    expect(await screen.findByText("Listing created")).toBeInTheDocument();
    expect(screen.getAllByText("Published").length).toBeGreaterThan(0);
    expect(screen.getByText("Your listing is now visible to customers.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /add parking spaces/i })).toHaveAttribute(
      "href",
      `/owner/listings/${listingId}`,
    );
    expect(createListingMock).toHaveBeenCalledWith(
      ownerId,
      expect.objectContaining({
        title: "Marine Drive Parking",
        address: "Marine Drive",
        city: "Mumbai",
        price: "50",
        capacity: "2",
      }),
    );
  });

  it("shows a real database error and lets the owner retry", async () => {
    createListingMock.mockRejectedValue(new Error("database unavailable"));
    renderForm();

    fillValidForm();
    fireEvent.click(screen.getByRole("button", { name: /create listing/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("database unavailable");
    expect(screen.getByRole("button", { name: /create listing/i })).toBeEnabled();
    expect(createListingMock).toHaveBeenCalledTimes(1);
  });
});

describe("ListingForm edit flow", () => {
  it("loads the saved values and preserves the database status", async () => {
    updateListingMock.mockResolvedValue({ ...listing, title: "Updated parking", status: "APPROVED" });
    renderForm({ mode: "edit", listing, existingSpaceCount: 2 });

    expect(screen.getByLabelText("Title")).toHaveValue("Marine Drive Parking");
    expect(screen.getByLabelText("Street address")).toHaveValue("Marine Drive");
    expect(screen.getByLabelText("Capacity (number of spaces)")).toHaveValue(2);

    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Updated parking" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(await screen.findByText("Changes saved")).toBeInTheDocument();
    expect(screen.getAllByText("Published").length).toBeGreaterThan(0);
    expect(updateListingMock).toHaveBeenCalledWith({
      ownerId,
      listingId,
      values: expect.objectContaining({ title: "Updated parking" }),
      existingSpaceCount: 2,
    });
  });

  it("shows ownership errors returned by the update policy", async () => {
    updateListingMock.mockRejectedValue(new Error("You can only manage your own listings and spaces."));
    renderForm({ mode: "edit", listing, existingSpaceCount: 2 });

    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You can only manage your own listings and spaces.",
    );
  });
});

describe("ListingForm image uploads", () => {
  it("rejects unsupported files before uploading", async () => {
    renderForm();

    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.change(screen.getByLabelText(/add photos/i), { target: { files: [file] } });

    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a JPEG, PNG, WebP or AVIF image.");
    expect(uploadImageMock).not.toHaveBeenCalled();
  });

  it("reports a failed upload and retries only the failed file", async () => {
    uploadImageMock
      .mockRejectedValueOnce(new Error("storage unavailable"))
      .mockResolvedValueOnce("owner/new-photo.png");

    renderForm();

    const file = new File(["image"], "photo.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/add photos/i), { target: { files: [file] } });

    expect(await screen.findByRole("alert")).toHaveTextContent("storage unavailable");
    fireEvent.click(screen.getByRole("button", { name: /retry failed upload/i }));

    await waitFor(() => expect(uploadImageMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.getByRole("img", { name: "Listing photo 1" })).toBeInTheDocument();
  });

  it("deletes an unsaved upload when it is removed again", async () => {
    uploadImageMock.mockResolvedValue("owner/unsaved.png");
    renderForm();

    const file = new File(["image"], "photo.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/add photos/i), { target: { files: [file] } });

    const removeButton = await screen.findByRole("button", { name: "Remove photo 1" });
    fireEvent.click(removeButton);

    await waitFor(() => expect(removeImageMock).toHaveBeenCalledWith("owner/unsaved.png"));
    expect(screen.queryByRole("img", { name: "Listing photo 1" })).not.toBeInTheDocument();
  });

  it("detaches a saved photo without deleting the stored object", async () => {
    renderForm({
      mode: "edit",
      listing: { ...listing, images: ["owner/saved.png"] },
      existingSpaceCount: 0,
    });

    fireEvent.click(screen.getByRole("button", { name: "Remove photo 1" }));

    await waitFor(() =>
      expect(screen.queryByRole("img", { name: "Listing photo 1" })).not.toBeInTheDocument(),
    );
    expect(removeImageMock).not.toHaveBeenCalled();
  });
});
