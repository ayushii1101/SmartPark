import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Listing, Space } from "@/lib/types";

const createSpaceMock = vi.hoisted(() => vi.fn());
const renameSpaceMock = vi.hoisted(() => vi.fn());
const setSpaceStatusMock = vi.hoisted(() => vi.fn());
const deleteSpaceMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/owner", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/owner")>();
  return {
    ...actual,
    createSpace: createSpaceMock,
    renameSpace: renameSpaceMock,
    setSpaceStatus: setSpaceStatusMock,
    deleteSpace: deleteSpaceMock,
  };
});

import { OwnerError } from "@/lib/owner";
import { SpaceManager } from "./SpaceManager";

const listingId = "22222222-2222-4222-8222-222222222222";

const listing: Listing = {
  id: listingId,
  owner_id: "11111111-1111-4111-8111-111111111111",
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
  amenities: [],
  images: [],
  status: "APPROVED",
  created_at: "2026-01-01T00:00:00Z",
};

const spaceA1: Space = {
  id: "33333333-3333-4333-8333-333333333333",
  listing_id: listingId,
  space_number: "A1",
  status: "ACTIVE",
};

const spaceA2: Space = {
  id: "44444444-4444-4444-8444-444444444444",
  listing_id: listingId,
  space_number: "A2",
  status: "ACTIVE",
};

function renderManager(spaces: Space[] = [spaceA1], overrides: Partial<Listing> = {}) {
  const onChanged = vi.fn();
  render(<SpaceManager listing={{ ...listing, ...overrides }} spaces={spaces} onChanged={onChanged} />);
  return { onChanged };
}

function typeNewNumber(value: string) {
  fireEvent.change(screen.getByLabelText("Add a parking space"), { target: { value } });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("SpaceManager capacity", () => {
  it("shows the space count and blocks adding when capacity is reached", () => {
    renderManager([spaceA1, spaceA2], { capacity: 2 });

    expect(screen.getByText(/2 of 2 spaces created/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add space/i })).toBeDisabled();
    expect(screen.getByText(/increase the listing capacity to add another space/i)).toBeInTheDocument();
  });

  it("warns when more spaces exist than the listing capacity", () => {
    renderManager([spaceA1, spaceA2], { capacity: 1 });

    expect(screen.getAllByText(/capacity mismatch/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/2 spaces exist but capacity is 1/i)).toBeInTheDocument();
  });

  it("reports a capacity rejection returned by the database", async () => {
    createSpaceMock.mockRejectedValue(
      new OwnerError("This listing has 2 spaces. Increase the listing capacity before adding another space.", "CAPACITY_REACHED"),
    );
    renderManager([spaceA1], { capacity: 3 });

    typeNewNumber("B1");
    fireEvent.click(screen.getByRole("button", { name: /add space/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/increase the listing capacity/i);
  });
});

describe("SpaceManager duplicate numbers", () => {
  it("rejects a duplicate before calling the database", () => {
    renderManager([spaceA1], { capacity: 3 });

    typeNewNumber("a1");
    fireEvent.click(screen.getByRole("button", { name: /add space/i }));

    expect(screen.getByText("A space with that number already exists for this listing.")).toBeInTheDocument();
    expect(createSpaceMock).not.toHaveBeenCalled();
  });

  it("rejects a rename that collides with another space", () => {
    renderManager([spaceA1, spaceA2], { capacity: 3 });

    fireEvent.click(screen.getByRole("button", { name: "Rename Space A1" }));
    fireEvent.change(screen.getByLabelText("Space number"), { target: { value: "A2" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    expect(screen.getByText("A space with that number already exists for this listing.")).toBeInTheDocument();
    expect(renameSpaceMock).not.toHaveBeenCalled();
  });
});

describe("SpaceManager actions", () => {
  it("adds a space and refreshes the listing data", async () => {
    const created = { ...spaceA1, id: "55555555-5555-4555-8555-555555555555", space_number: "B1" };
    createSpaceMock.mockResolvedValue(created);
    const { onChanged } = renderManager([spaceA1], { capacity: 3 });

    typeNewNumber("B1");
    fireEvent.click(screen.getByRole("button", { name: /add space/i }));

    expect(await screen.findByText("Space B1 added.")).toBeInTheDocument();
    expect(createSpaceMock).toHaveBeenCalledWith({ listingId, spaceNumber: "B1", capacity: 3 });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("renames a space", async () => {
    renameSpaceMock.mockResolvedValue({ ...spaceA1, space_number: "A9" });
    const { onChanged } = renderManager();

    fireEvent.click(screen.getByRole("button", { name: "Rename Space A1" }));
    fireEvent.change(screen.getByLabelText("Space number"), { target: { value: "A9" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    expect(await screen.findByText("Space A9 renamed.")).toBeInTheDocument();
    expect(renameSpaceMock).toHaveBeenCalledWith({ spaceId: spaceA1.id, spaceNumber: "A9" });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("explains why a space with upcoming bookings cannot be deactivated", async () => {
    setSpaceStatusMock.mockRejectedValue(
      new OwnerError(
        "This space has 2 upcoming bookings. It cannot be deactivated until those bookings have ended or been cancelled.",
        "SPACE_HAS_FUTURE_BOOKINGS",
      ),
    );
    renderManager();

    fireEvent.click(screen.getByRole("button", { name: "Deactivate" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/upcoming bookings/i);
    expect(setSpaceStatusMock).toHaveBeenCalledWith({ spaceId: spaceA1.id, status: "INACTIVE" });
  });

  it("requires confirmation before deleting and explains booking history protection", async () => {
    deleteSpaceMock.mockRejectedValue(
      new OwnerError(
        "This space has 1 booking record. Deleting it would erase booking history, so deactivate it instead.",
        "SPACE_HAS_BOOKINGS",
      ),
    );
    renderManager();

    fireEvent.click(screen.getByRole("button", { name: "Delete Space A1" }));

    expect(screen.getByText(/Delete Space A1\? This cannot be undone/i)).toBeInTheDocument();
    expect(deleteSpaceMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete space" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/erase booking history/i);
    expect(deleteSpaceMock).toHaveBeenCalledWith(spaceA1.id);
  });

  it("can cancel the delete confirmation", () => {
    renderManager();

    fireEvent.click(screen.getByRole("button", { name: "Delete Space A1" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByText(/Delete Space A1\? This cannot be undone/i)).not.toBeInTheDocument();
    expect(deleteSpaceMock).not.toHaveBeenCalled();
  });
});
