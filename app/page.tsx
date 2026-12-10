"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { SignInButton, SignedIn, SignedOut } from "@clerk/nextjs";
import Link from "next/link";

const CATEGORY_LABEL: Record<string, string> = {
  power_tools: "Power tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  automotive: "Automotive",
  other: "Other",
};

/**
 * The public board. It calls the one Convex query that takes no auth, and that
 * query returns a name and a category per tool and nothing else. There is no
 * owner on this page because there is no owner in the response.
 */
export default function Home() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <>
      <nav className="nav">
        <span className="brand">LendLoop</span>
        <span className="spacer" />
        <SignedOut>
          <SignInButton mode="modal">
            <button className="primary">Sign in to lend or borrow</button>
          </SignInButton>
        </SignedOut>
        <SignedIn>
          <Link className="btn primary" href="/dashboard">
            Go to the board
          </Link>
        </SignedIn>
      </nav>

      <main className="wrap">
        <h1>Borrow what you need. Lend what you don&rsquo;t.</h1>
        <p className="tagline">
          A tool board for one neighbourhood. Everything below is available
          right now. Sign in to see who has it and ask to borrow it.
        </p>

        <h2>Available now</h2>

        {tools === undefined && <p className="empty">Loading the board.</p>}

        {tools && tools.length === 0 && (
          <p className="empty">
            Nothing is listed yet. Sign in and be the first to lend something.
          </p>
        )}

        {tools && tools.length > 0 && (
          <div className="grid">
            {tools.map((tool, i) => (
              <article className="card" key={`${tool.name}-${i}`}>
                <h3>{tool.name}</h3>
                <span className="meta">
                  {CATEGORY_LABEL[tool.category] ?? tool.category}
                </span>
              </article>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
