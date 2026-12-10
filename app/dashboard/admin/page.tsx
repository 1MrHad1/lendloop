"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { STATUS_LABEL } from "@/lib/labels";
import { useGuardedAction } from "@/components/useAction";

/**
 * Admin view. Note that this page renders nothing special for a non-admin: the
 * queries behind it throw on the server, so a user who guesses the URL sees an
 * error rather than data. The route is not the control.
 */
export default function AdminPage() {
  const me = useQuery(api.users.me);
  const users = useQuery(api.users.listUsers);
  const loans = useQuery(api.tools.allLoansForAdmin);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { run, error, busy } = useGuardedAction();

  if (me && me.role !== "admin") {
    return (
      <>
        <h1>Admin</h1>
        <p className="error">This area is for administrators.</p>
      </>
    );
  }

  return (
    <>
      <h1>Admin</h1>
      <p className="tagline">
        Everyone on the board, and every loan in the system.
      </p>
      {error && <p className="error">{error}</p>}

      <h2>People</h2>
      {users === undefined ? (
        <p className="empty">Loading.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Trusted lender</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u._id}>
                <td>{u.name ?? u.email ?? "Unnamed"}</td>
                <td className="meta">{u.role}</td>
                <td>
                  {u.trustedLender ? (
                    <span className="badge">Trusted</span>
                  ) : (
                    <span className="meta">No</span>
                  )}
                </td>
                <td>
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(() =>
                        setTrusted({
                          userId: u._id as Id<"users">,
                          trusted: !u.trustedLender,
                        }),
                      )
                    }
                  >
                    {u.trustedLender ? "Remove trust" : "Mark trusted"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>All loans</h2>
      {loans === undefined ? (
        <p className="empty">Loading.</p>
      ) : loans.length === 0 ? (
        <p className="empty">No loans yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Loan</th>
              <th>Dates</th>
              <th>Status</th>
              <th>Reminders</th>
            </tr>
          </thead>
          <tbody>
            {loans.map((l) => (
              <tr key={l._id}>
                <td className="meta">{l._id}</td>
                <td className="meta">
                  {l.startDate} to {l.endDate}
                </td>
                <td>{STATUS_LABEL[l.status] ?? l.status}</td>
                <td className="meta">{l.reminderCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
