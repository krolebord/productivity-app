import { type InAppLinkKind, useInAppLinkKind } from "@productivity/core/data/in-app-links";
import { type InAppLink, parseInAppLink } from "@productivity/core/in-app-links";
import { ArrowLeftRight, CircleCheck, type LucideIcon, Repeat, StickyNote, Wallet } from "lucide-react";
import type { ComponentProps } from "react";
import { defaultComponents, type ExtraProps } from "streamdown";
import { useOpenInAppLink } from "@/lib/use-open-in-app-link";

const ExternalLink = defaultComponents.a;

const KIND_ICONS: Record<InAppLinkKind, LucideIcon> = {
  note: StickyNote,
  task: CircleCheck,
  account: Wallet,
  transaction: ArrowLeftRight,
  habit: Repeat,
};

/** A link in an assistant reply: in-app links open their row here, others keep Streamdown's confirmation. */
export function ReplyLink({ node, href, children, ...props }: ComponentProps<"a"> & ExtraProps) {
  const link = href ? parseInAppLink(href, window.location.origin) : null;
  if (!link) {
    return (
      <ExternalLink node={node} href={href} {...props}>
        {children}
      </ExternalLink>
    );
  }
  return (
    <InAppLinkBadge href={href} link={link}>
      {children}
    </InAppLinkBadge>
  );
}

function InAppLinkBadge({ link, href, children }: ComponentProps<"a"> & { link: InAppLink }) {
  const openLink = useOpenInAppLink();
  const KindIcon = KIND_ICONS[useInAppLinkKind([link])(link)];
  return (
    <a
      href={href}
      className="wrap-anywhere rounded-md bg-primary/10 box-decoration-clone px-1.5 py-px font-medium text-accent-foreground transition-colors hover:bg-primary/20 dark:bg-primary/20 dark:hover:bg-primary/30"
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        void openLink(link);
      }}
    >
      <KindIcon aria-hidden className="mr-1 inline size-[0.9em] align-[-0.1em]" />
      {children}
    </a>
  );
}
