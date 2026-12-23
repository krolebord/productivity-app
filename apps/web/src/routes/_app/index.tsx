import { createFileRoute, redirect } from "@tanstack/react-router";
import { defaultHomePath } from "@/lib/default-home-store";
import { takeReturnPath } from "@/lib/return-path";

export const Route = createFileRoute("/_app/")({
  beforeLoad: () => {
    // Every sign-in method ends here.
    const returnPath = takeReturnPath();
    throw returnPath ? redirect({ href: returnPath }) : redirect({ to: defaultHomePath() });
  },
});
