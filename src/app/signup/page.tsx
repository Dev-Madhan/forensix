import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getSessionCookie } from "better-auth/cookies";
import { getServerSession } from "@/lib/session";
import { SignUpCard } from "@/features/auth/components/signup-form";

export const metadata: Metadata = {
  title: "Create Account | Forensix",
  description: "Register for an authorized Forensix investigator account.",
};

export default async function SignUpPage() {
  // Only verify session when a session cookie is present; unauthenticated visitors skip DB work entirely
  const reqHeaders = await headers();
  if (getSessionCookie(reqHeaders)) {
    const session = await getServerSession();
    if (session) {
      redirect("/");
    }
  }

  return (
    <main className="flex flex-1 items-center justify-center py-4 md:py-8">
      <SignUpCard
        brandName="Forensix"
        heading="Create account"
        subheading="Register your credentials to access the Forensix investigation suite."
        namePlaceholder="Full Name"
        emailPlaceholder="example@gmail.com"
        badgeIdPlaceholder="Badge ID (i.e BADGE-12345)"
        passwordPlaceholder="Password (min 8 characters)"
        confirmPasswordPlaceholder="Confirm password"
        submitLabel="Register & Get Started"
        dividerText="or sign up with SSO"
        bottomPromptText="Already have an account?"
        bottomPromptLinkText="Sign in"
        bottomPromptHref="/auth"
      />
    </main>
  );
}
