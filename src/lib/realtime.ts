import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Best-effort Realtime refresh for booking activity.
 *
 * The subscription is only an accelerator: dashboards also poll on an interval
 * and expose a manual refresh, so a missing Realtime publication, lost socket
 * or RLS-filtered event still leaves the data reachable.
 */
export function useBookingsRealtime(channelName: string, onChange: () => void) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (typeof window === "undefined") return;

    let active = true;
    const channel = supabase
      .channel(channelName)
      .on("postgres_changes", { event: "*", schema: "public", table: "bookings" }, () => {
        if (active) onChangeRef.current();
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [channelName]);
}
