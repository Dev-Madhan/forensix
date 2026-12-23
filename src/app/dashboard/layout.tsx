import React from "react";
import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/session";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerSession();

  if (!session || !session.user) {
    redirect("/auth");
  }

  return children;
}
