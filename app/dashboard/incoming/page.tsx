"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { LoanTable } from "@/components/LoanTable";
import { useGuardedAction } from "@/components/useAction";

export default function IncomingPage() {
  const loans = useQuery(api.loans.incomingRequests);
  const decide = useMutation(api.loans.decide);
  const markReturned = useMutation(api.loans.markReturned);
  const { run, error, busy } = useGuardedAction();

  return (
    <>
      <h1>Incoming requests</h1>
      <p className="tagline">People asking to borrow your tools.</p>
      {error && <p className="error">{error}</p>}

      <LoanTable
        loans={loans as never}
        emptyText="Nobody has asked to borrow anything yet."
        renderActions={(loan) => (
          <div className="row">
            {loan.status === "requested" && (
              <>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      decide({
                        loanId: loan._id as Id<"loans">,
                        decision: "approved",
                      }),
                    )
                  }
                >
                  Approve
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(() =>
                      decide({
                        loanId: loan._id as Id<"loans">,
                        decision: "declined",
                      }),
                    )
                  }
                >
                  Decline
                </button>
              </>
            )}
            {loan.status === "approved" && (
              <button
                disabled={busy}
                onClick={() =>
                  run(() => markReturned({ loanId: loan._id as Id<"loans"> }))
                }
              >
                Mark returned
              </button>
            )}
          </div>
        )}
      />
    </>
  );
}
