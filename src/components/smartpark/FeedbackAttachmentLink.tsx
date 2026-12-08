import { useQuery } from "@tanstack/react-query";
import { Loader2, Paperclip } from "lucide-react";
import { feedbackAttachmentUrl } from "@/lib/feedback";

export function FeedbackAttachmentLink({ path }: { path: string }) {
  const attachment = useQuery({
    queryKey: ["feedback-attachment", path],
    queryFn: () => feedbackAttachmentUrl(path),
    staleTime: 1000 * 60 * 30,
    retry: 1,
  });

  if (attachment.isPending) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Preparing screenshot…
      </span>
    );
  }

  if (attachment.isError || !attachment.data) {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <Paperclip className="size-4" aria-hidden /> Screenshot unavailable
      </span>
    );
  }

  return (
    <a
      href={attachment.data}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
    >
      <Paperclip className="size-4" aria-hidden /> View screenshot
    </a>
  );
}
