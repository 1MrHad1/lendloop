"use client";

import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  CATEGORIES,
  CATEGORY_LABEL,
  CONDITIONS,
  CONDITION_LABEL,
  Category,
  Condition,
} from "@/lib/labels";
import { useGuardedAction } from "@/components/useAction";

export default function ListingsPage() {
  const listings = useQuery(api.tools.myListings);
  const create = useMutation(api.tools.create);
  const remove = useMutation(api.tools.remove);
  const { run, error, busy } = useGuardedAction();

  const [name, setName] = useState("");
  const [category, setCategory] = useState<Category>("power_tools");
  const [condition, setCondition] = useState<Condition>("good");
  const [description, setDescription] = useState("");

  return (
    <>
      <h1>My listings</h1>
      <p className="tagline">Tools you have offered to the neighbourhood.</p>

      {error && <p className="error">{error}</p>}

      <section className="form">
        <h2>List a tool</h2>
        <label htmlFor="n">Name</label>
        <input id="n" value={name} onChange={(e) => setName(e.target.value)} />

        <label htmlFor="c">Category</label>
        <select
          id="c"
          value={category}
          onChange={(e) => setCategory(e.target.value as Category)}
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>

        <label htmlFor="cond">Condition</label>
        <select
          id="cond"
          value={condition}
          onChange={(e) => setCondition(e.target.value as Condition)}
        >
          {CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {CONDITION_LABEL[c]}
            </option>
          ))}
        </select>

        <label htmlFor="d">Short description</label>
        <textarea
          id="d"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <div style={{ marginTop: 12 }}>
          <button
            className="primary"
            disabled={busy || name.trim().length < 2}
            onClick={() =>
              run(async () => {
                await create({ name, category, condition, description });
                setName("");
                setDescription("");
              })
            }
          >
            Add listing
          </button>
        </div>
      </section>

      <h2>Listed</h2>
      {listings === undefined && <p className="empty">Loading.</p>}
      {listings && listings.length === 0 && (
        <p className="empty">You have not listed anything yet.</p>
      )}

      <div className="grid">
        {listings?.map((tool) => (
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
              <button
                className="link"
                disabled={busy}
                onClick={() => run(() => remove({ toolId: tool._id }))}
              >
                Remove
              </button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
