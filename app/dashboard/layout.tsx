"use client";

import { useEffect } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Nav } from "@/components/Nav";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const me = useQuery(api.users.me);
  const ensureProfile = useMutation(api.users.ensureProfile);

  // First sign-in creates the profile row that every RBAC check resolves
  // against. `me === null` means authenticated but no row yet.
  useEffect(() => {
    if (me === null) void ensureProfile({});
  }, [me, ensureProfile]);

  return (
    <>
      <Nav isAdmin={me?.role === "admin"} />
      <main className="wrap">{children}</main>
    </>
  );
}
