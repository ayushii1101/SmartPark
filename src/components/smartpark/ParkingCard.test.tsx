import { render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Listing } from "@/lib/types";

const images = vi.hoisted(() => ({
  data: undefined as string[] | undefined,
  isError: false,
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

vi.mock("@/lib/images", () => ({
  useImageUrls: () => ({ data: images.data, isError: images.isError }),
}));

import { ParkingCard } from "./ParkingCard";

const listing: Listing = {
  id: "11111111-1111-4111-8111-111111111111",
  owner_id: "22222222-2222-4222-8222-222222222222",
  title: "Marine Drive Parking",
  description: "Covered parking",
  address: "Marine Drive",
  city: "Mumbai",
  latitude: null,
  longitude: null,
  vehicle_type: "CAR",
  price: 50,
  price_unit: "HOUR",
  capacity: 10,
  amenities: ["CCTV"],
  images: ["owner/photo.jpg"],
  status: "APPROVED",
  created_at: "2026-01-01T00:00:00Z",
};

beforeEach(() => {
  images.data = ["https://signed.example/photo"];
  images.isError = false;
});

describe("ParkingCard", () => {
  it("renders the real rating and review count", () => {
    render(<ParkingCard listing={listing} rating={4.5} reviewCount={3} />);

    expect(screen.getByText("Marine Drive Parking")).toBeInTheDocument();
    expect(screen.getByText("4.5")).toBeInTheDocument();
    expect(screen.getByText("(3)")).toBeInTheDocument();
    expect(screen.getByText("Marine Drive, Mumbai")).toBeInTheDocument();
  });

  it("shows New when a listing has no reviews", () => {
    render(<ParkingCard listing={listing} rating={null} reviewCount={0} />);

    expect(screen.getByText("New")).toBeInTheDocument();
  });

  it("labels a missing photo as unavailable when signing fails", () => {
    images.data = undefined;
    images.isError = true;

    render(<ParkingCard listing={listing} rating={null} reviewCount={0} />);

    expect(screen.getByRole("img", { name: "Photo unavailable" })).toBeInTheDocument();
  });

  it("distinguishes an absent photo from a signing failure", () => {
    images.data = [];
    images.isError = false;

    render(<ParkingCard listing={listing} rating={null} reviewCount={0} />);

    expect(screen.getByRole("img", { name: "No photo provided" })).toBeInTheDocument();
  });
});
