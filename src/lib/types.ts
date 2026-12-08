import type { Database } from "@/integrations/supabase/types";

type Tables = Database["public"]["Tables"];
type Enums = Database["public"]["Enums"];

export type AppRole = Enums["app_role"];
export type ListingStatus = Enums["listing_status"];
export type BookingStatus = Enums["booking_status"];
export type ParkingStatus = Enums["parking_status"];
export type PriceUnit = Enums["price_unit"];
export type VehicleType = Enums["vehicle_type"];
export type ReportStatus = Enums["report_status"];
export type FeedbackCategory = Enums["feedback_category"];
export type FeedbackStatus = Enums["feedback_status"];

export type Profile = Tables["profiles"]["Row"];
export type Listing = Tables["parking_listings"]["Row"];
export type Space = Tables["parking_spaces"]["Row"];
export type Booking = Tables["bookings"]["Row"];
export type Review = Tables["reviews"]["Row"];
export type Report = Tables["reports"]["Row"];
export type Feedback = Tables["feedback"]["Row"];

export const VEHICLE_TYPES: VehicleType[] = ["CAR", "BIKE", "SUV", "TRUCK", "ANY"];
export const PRICE_UNITS: PriceUnit[] = ["HOUR", "DAY", "MONTH"];
export const AMENITIES = [
  "CCTV",
  "Covered",
  "24/7 Access",
  "Security Guard",
  "EV Charging",
  "Well Lit",
  "Gated",
  "Wheelchair Access",
] as const;

export const unitLabel: Record<PriceUnit, string> = { HOUR: "hr", DAY: "day", MONTH: "month" };
export const vehicleLabel: Record<VehicleType, string> = {
  CAR: "Car",
  BIKE: "Bike",
  SUV: "SUV",
  TRUCK: "Truck",
  ANY: "Any vehicle",
};
