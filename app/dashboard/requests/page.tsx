"use client";

import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { LoanTable } from "@/components/LoanTable";
import { useGuardedAction } from "@/components/useAction";

export default function MyRequestsPage() {
  const loans = useQuery(api.loans.myRequests);
  const markReturned = useMutation(api.loans.markReturned);
  const { run, error, busy } = useGuardedAction();

  return (
    <>
      <h1>My requests</h1>
      <p className="tagline">Tools you have asked to borrow.</p>
      {error && <p className="error">{error}</p>}

      <LoanTable
        loans={loans as never}
        emptyText="You have not asked to borrow anything yet."
        renderActions={(loan) =>
          loan.status === "approved" ? (
            <button
              disabled={busy}
              onClick={() =>
                run(() =>
                  markReturned({ loanId: loan._id as Id<"loans"> }),
                )
              }
            >
              Mark returned
            </button>
          ) : null
        }
      />
    </>
  );
}
