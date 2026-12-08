import { Link } from "@tanstack/react-router";
import { Construction } from "lucide-react";
import { EmptyState } from "@/components/smartpark/States";
import { Button } from "@/components/ui/button";

export function ComingSoon({ title }: { title: string }) {
  return (
    <div className="container-page py-16">
      <EmptyState
        icon={Construction}
        title={title}
        description="This page is being built and will be available soon."
        action={<Button asChild><Link to="/">Back to home</Link></Button>}
      />
    </div>
  );
}
