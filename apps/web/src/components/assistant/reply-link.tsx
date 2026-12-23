import { parseInAppLink } from "@productivity/core/in-app-links";
import type { ComponentProps } from "react";
import { defaultComponents, type ExtraProps } from "streamdown";
import { useOpenInAppLink } from "@/lib/use-open-in-app-link";

const ExternalLink = defaultComponents.a;

/** A link in an assistant reply: in-app links open their row here, others keep Streamdown's confirmation. */
export function ReplyLink({ node, href, children, ...props }: ComponentProps<"a"> & ExtraProps) {
  const openLink = useOpenInAppLink();
  const link = href ? parseInAppLink(href, window.location.origin) : null;
  if (!link) {
    return (
      <ExternalLink node={node} href={href} {...props}>
        {children}
      </ExternalLink>
    );
  }
  return (
    <a
      href={href}
      className="wrap-anywhere font-medium text-primary underline"
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        void openLink(link);
      }}
    >
      {children}
    </a>
  );
}
