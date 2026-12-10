"use client";

import { STATUS_LABEL, AUTOMATION_LABEL, timeAgo } from "@/lib/labels";

export type LoanRow = {
  _id: string;
  toolName: string;
  status: string;
  startDate: string;
  endDate: string;
  reminderCount: number;
  recentAutomation: { kind: string; detail?: string; createdAt: number }[];
};

/**
 * Shared table for "My requests" and "Incoming requests". The automation
 * column is the bonus requirement: recent workflow activity is surfaced in the
 * product, so a failed run is visible to the people it affects.
 */
export function LoanTable({
  loans,
  renderActions,
  emptyText,
}: {
  loans: LoanRow[] | undefined;
  renderActions?: (loan: LoanRow) => React.ReactNode;
  emptyText: string;
}) {
  if (loans === undefined) return <p className="empty">Loading.</p>;
  if (loans.length === 0) return <p className="empty">{emptyText}</p>;

  return (
    <table>
      <thead>
        <tr>
          <th>Tool</th>
          <th>Dates</th>
          <th>Status</th>
          <th>Automation</th>
          {renderActions && <th>Actions</th>}
        </tr>
      </thead>
      <tbody>
        {loans.map((loan) => {
          const latest = loan.recentAutomation[0];
          return (
            <tr key={loan._id}>
              <td>{loan.toolName}</td>
              <td className="meta">
                {loan.startDate} to {loan.endDate}
              </td>
              <td>
                <span
                  className={loan.status === "approved" ? "badge" : "badge out"}
                >
                  {STATUS_LABEL[loan.status] ?? loan.status}
                </span>
              </td>
              <td className="meta">
                {latest ? (
                  <>
                    {AUTOMATION_LABEL[latest.kind] ?? latest.kind}{" "}
                    {timeAgo(latest.createdAt)}
                    {loan.reminderCount > 0 && (
                      <>
                        <br />
                        {loan.reminderCount} reminder
                        {loan.reminderCount === 1 ? "" : "s"} in total
                      </>
                    )}
                  </>
                ) : (
                  "No activity yet"
                )}
              </td>
              {renderActions && <td>{renderActions(loan)}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
