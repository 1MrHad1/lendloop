"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";

const LINKS = [
  { href: "/dashboard", label: "Board" },
  { href: "/dashboard/listings", label: "My listings" },
  { href: "/dashboard/requests", label: "My requests" },
  { href: "/dashboard/incoming", label: "Incoming requests" },
];

export function Nav({ isAdmin }: { isAdmin: boolean }) {
  const path = usePathname();
  return (
    <nav className="nav">
      <Link className="brand" href="/">
        LendLoop
      </Link>
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          className={path === l.href ? "active" : ""}
        >
          {l.label}
        </Link>
      ))}
      {isAdmin && (
        <Link
          href="/dashboard/admin"
          className={path === "/dashboard/admin" ? "active" : ""}
        >
          Admin
        </Link>
      )}
      <span className="spacer" />
      <UserButton afterSignOutUrl="/" />
    </nav>
  );
}
