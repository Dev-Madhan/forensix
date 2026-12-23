import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";

export interface SessionUserView {
  id: string;
  name: string;
  email: string;
  image?: string;
  avatar?: string;
  role: string;
}

/**
 * Request-memoized Better Auth session lookup.
 * Ensures layouts, pages, generateMetadata, and server queries called within
 * the same RSC render pass share a single session verification call.
 *
 * Intentionally does NOT swallow Next.js DYNAMIC_SERVER_USAGE or redirect errors.
 */
export const getServerSession = cache(async () => {
  const reqHeaders = await headers();
  return auth.api.getSession({ headers: reqHeaders });
});

/**
 * Returns a normalized minimal user projection for UI shells/headers/sidebars,
 * reusing the request-memoized session.
 */
export const getSessionUser = cache(async (): Promise<SessionUserView | null> => {
  const session = await getServerSession();
  if (!session?.user) return null;

  const role = (session.user as { role?: string }).role || "INVESTIGATOR";
  const image = session.user.image ?? undefined;

  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    image,
    avatar: image,
    role,
  };
});
