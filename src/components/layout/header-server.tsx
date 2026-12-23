import { headers } from "next/headers";
import { getSessionUser } from "@/lib/session";
import { Header } from "@/components/layout/header";

const HIDDEN_HEADER_PREFIXES = ["/auth", "/signup", "/dashboard", "/case-details"];

/**
 * Server component wrapper that skips session verification completely on routes
 * where the global Header is hidden (auth, signup, dashboard, case-details),
 * and reuses the request-memoized session on all other routes.
 */
export async function HeaderServer() {
  const reqHeaders = await headers();
  const pathname = reqHeaders.get("x-forensix-pathname") || "";

  if (
    HIDDEN_HEADER_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    )
  ) {
    return null;
  }

  const user = await getSessionUser();

  if (!user) {
    return <Header user={null} />;
  }

  return (
    <Header
      user={{
        name: user.name,
        email: user.email,
        image: user.image,
        role: user.role,
      }}
    />
  );
}
