"use client";

import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import {
  CATEGORIES,
  CATEGORY_LABEL,
  CONDITION_LABEL,
  Category,
  Condition,
} from "@/lib/labels";
import { useGuardedAction } from "@/components/useAction";

export default function BoardPage() {
  const [category, setCategory] = useState<Category | "">("");
  const [openFor, setOpenFor] = useState<Id<"tools"> | null>(null);

  const tools = useQuery(api.tools.listForMembers, {
    ...(category ? { category } : {}),
  });
  const me = useQuery(api.users.me);
  const request = useMutation(api.loans.request);
  const { run, error, busy } = useGuardedAction();

  const today = new Date().toISOString().slice(0, 10);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);

  return (
    <>
      <h1>The board</h1>
      <p className="tagline">
        Everything the neighbourhood has offered up. Filter by category, then
        ask to borrow.
      </p>

      <div className="row">
        <label htmlFor="cat" style={{ margin: 0 }}>
          Category
        </label>
        <select
          id="cat"
          style={{ width: "auto" }}
          value={category}
          onChange={(e) => setCategory(e.target.value as Category | "")}
        >
          <option value="">All</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
      </div>

      {error && <p className="error">{error}</p>}

      {tools === undefined && <p className="empty">Loading.</p>}
      {tools && tools.length === 0 && (
        <p className="empty">Nothing listed in this category yet.</p>
      )}

      <div className="grid" style={{ marginTop: 18 }}>
        {tools?.map((tool) => {
          const mine = me && tool.ownerId === me._id;
          return (
            <article className="card" key={tool._id}>
              <h3>{tool.name}</h3>
              <span className="meta">
                {CATEGORY_LABEL[tool.category as Category]} &middot;{" "}
                {CONDITION_LABEL[tool.condition as Condition]}
              </span>
              <p className="desc">{tool.description}</p>
              <div className="row" style={{ marginTop: 10 }}>
                <span className={tool.available ? "badge" : "badge out"}>
                  {tool.available ? "Available" : "On loan"}
                </span>
                {tool.ownerTrusted && <span className="badge">Trusted lender</span>}
              </div>
              <p className="meta" style={{ marginTop: 8 }}>
                {mine ? "Your listing" : `Offered by ${tool.ownerName}`}
              </p>

              {!mine && tool.available && (
                <div style={{ marginTop: 10 }}>
                  {openFor === tool._id ? (
                    <>
                      <label htmlFor={`s-${tool._id}`}>From</label>
                      <input
                        id={`s-${tool._id}`}
                        type="date"
                        value={start}
                        min={today}
                        onChange={(e) => setStart(e.target.value)}
                      />
                      <label htmlFor={`e-${tool._id}`}>Until</label>
                      <input
                        id={`e-${tool._id}`}
                        type="date"
                        value={end}
                        min={start}
                        onChange={(e) => setEnd(e.target.value)}
                      />
                      <div className="row" style={{ marginTop: 10 }}>
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await request({
                                toolId: tool._id,
                                startDate: start,
                                endDate: end,
                              });
                              setOpenFor(null);
                            })
                          }
                        >
                          Send request
                        </button>
                        <button onClick={() => setOpenFor(null)}>Cancel</button>
                      </div>
                    </>
                  ) : (
                    <button onClick={() => setOpenFor(tool._id)}>
                      Ask to borrow
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
