/**
 * Public sandbox for the LendLoop take-home.
 *
 * Everything below imports the same modules the server uses. Nothing here
 * reimplements a policy or a signature, which is the entire point: a reviewer
 * clicking these buttons is exercising the code that guards the database.
 */

import {
  Actor,
  LoanRef,
  Decision,
  canActOnTool,
  canDecideLoan,
  canMarkReturned,
  canRequestTool,
  canAdminister,
} from "../../shared/policy";

import {
  sign,
  verify,
  reminderIdempotencyKey,
  REPLAY_WINDOW_MS,
} from "../../shared/signing";

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

/* ------------------------------------------------------------------ */
/* 1. Authorisation                                                     */
/* ------------------------------------------------------------------ */

const ACTORS: Record<string, { actor: Actor; label: string }> = {
  ana: { actor: { id: "user_ana", role: "user" }, label: "Ana (owns the hedge trimmer, lender)" },
  ben: { actor: { id: "user_ben", role: "user" }, label: "Ben (borrowed it)" },
  cleo: { actor: { id: "user_cleo", role: "user" }, label: "Cleo (unrelated neighbour)" },
  dev: { actor: { id: "user_dev", role: "admin" }, label: "Dev (admin)" },
};

const TOOL = { ownerId: "user_ana" };

const ACTIONS: Record<
  string,
  { label: string; call: string; run: (a: Actor, loan: LoanRef) => Decision }
> = {
  decide: {
    label: "Approve this borrow request",
    call: "canDecideLoan(actor, loan)",
    run: (a, loan) => canDecideLoan(a, loan),
  },
  returned: {
    label: "Mark the loan returned",
    call: "canMarkReturned(actor, loan)",
    run: (a, loan) => canMarkReturned(a, loan),
  },
  edit: {
    label: "Edit or remove the listing",
    call: "canActOnTool(actor, tool)",
    run: (a) => canActOnTool(a, TOOL),
  },
  borrow: {
    label: "Request to borrow the trimmer",
    call: "canRequestTool(actor, tool)",
    run: (a) => canRequestTool(a, TOOL),
  },
  admin: {
    label: "Open the admin area",
    call: "canAdminister(actor)",
    run: (a) => canAdminister(a),
  },
};

function fillSelect(el: HTMLSelectElement, entries: [string, string][]) {
  el.innerHTML = entries
    .map(([v, l]) => `<option value="${v}">${l}</option>`)
    .join("");
}

function renderRbac() {
  const actorKey = ($("actor") as HTMLSelectElement).value;
  const actionKey = ($("action") as HTMLSelectElement).value;
  const status = ($("status") as HTMLSelectElement)
    .value as LoanRef["status"];

  const entry = ACTORS[actorKey];
  const action = ACTIONS[actionKey];
  if (!entry || !action) return;

  const loan: LoanRef = {
    lenderId: "user_ana",
    borrowerId: "user_ben",
    status,
  };

  const decision = action.run(entry.actor, loan);
  const out = $("rbac-out");

  if (decision.allowed) {
    out.className = "verdict allow";
    out.innerHTML =
      `<span class="tag">Allowed</span>` +
      `<span>The server would carry out this action.</span>`;
  } else {
    out.className = "verdict deny";
    out.innerHTML =
      `<span class="tag">Refused</span>` +
      `<span>The server throws <code>AuthError</code> and the caller sees: ` +
      `<em>${decision.reason}</em></span>`;
  }

  $("rbac-call").textContent =
    `// shared/policy.ts, called from convex/lib/rbac.ts\n` +
    `const actor = { id: "${entry.actor.id}", role: "${entry.actor.role}" };\n` +
    `const loan  = { lenderId: "user_ana", borrowerId: "user_ben", status: "${status}" };\n\n` +
    `${action.call}\n` +
    `// => ${JSON.stringify(decision)}`;
}

/* ------------------------------------------------------------------ */
/* 2. Webhook signing                                                   */
/* ------------------------------------------------------------------ */

const DEFAULT_BODY = JSON.stringify(
  {
    event: "request_created",
    eventId: "loan_7Kq2:request_created:requested",
    toolName: "Hedge trimmer",
    startDate: "2026-12-12",
    endDate: "2026-12-14",
  },
  null,
  2,
);

function hmacOut(ok: boolean, title: string, detail: string) {
  const el = $("hmac-out");
  el.className = `verdict ${ok ? "allow" : "deny"}`;
  el.innerHTML =
    `<span class="tag">${title}</span><span>${detail}</span>`;
}

async function doSign() {
  const secret = ($("secret") as HTMLInputElement).value;
  const body = ($("body") as HTMLTextAreaElement).value;
  const ts = Date.now();
  const sig = await sign(secret, body, ts);
  ($("sig") as HTMLInputElement).value = sig;
  ($("ts") as HTMLInputElement).value = String(ts);
  hmacOut(
    true,
    "Signed",
    `HMAC-SHA256 over <code>\${timestamp}.\${body}</code>. Now change something and verify again.`,
  );
}

const REASON_TEXT: Record<string, string> = {
  missing_headers: "the signature or timestamp header was missing or malformed",
  stale: `the timestamp is outside the ${REPLAY_WINDOW_MS / 60000} minute replay window`,
  bad_signature: "the signature does not match the body",
};

async function doVerify(opts?: {
  secretOverride?: string;
  now?: number;
  label?: string;
}) {
  const secret = opts?.secretOverride ?? ($("secret") as HTMLInputElement).value;
  const body = ($("body") as HTMLTextAreaElement).value;
  const sig = ($("sig") as HTMLInputElement).value;
  const ts = ($("ts") as HTMLInputElement).value;

  if (!sig || !ts) {
    hmacOut(false, "Nothing to verify", "Press <strong>Sign it</strong> first.");
    return;
  }

  const result = await verify(secret, body, sig, ts, opts?.now ?? Date.now());

  if (result.ok) {
    hmacOut(
      true,
      "Accepted",
      `${opts?.label ?? "The signature matches"}. Convex would process this request.`,
    );
  } else {
    hmacOut(
      false,
      "Rejected",
      `${opts?.label ?? "Verification failed"}: ${REASON_TEXT[result.reason] ?? result.reason}. ` +
        `Convex returns <code>401</code> and never reads the body.`,
    );
  }
}

/* ------------------------------------------------------------------ */
/* 3. Idempotency                                                       */
/* ------------------------------------------------------------------ */

const ledger = new Set<string>();
let attempts = 0;
let applied = 0;
let reminderCount = 0;
const logLines: string[] = [];

function renderIdem(message?: string, ok = true) {
  $("c-attempts").textContent = String(attempts);
  $("c-applied").textContent = String(applied);
  $("c-count").textContent = String(reminderCount);
  $("idem-log").textContent = logLines.slice(-7).join("\n");

  if (message) {
    const el = $("idem-out");
    el.className = `verdict ${ok ? "allow" : "deny"}`;
    el.innerHTML = `<span class="tag">${ok ? "Applied" : "No-op"}</span><span>${message}</span>`;
  }
}

function deliver() {
  const mode = ($("keymode") as HTMLSelectElement).value;
  const loanId = "loan_7Kq2";
  const today = new Date().toISOString().slice(0, 10);

  const key =
    mode === "derived"
      ? reminderIdempotencyKey(loanId, today)
      : `${loanId}:${crypto.randomUUID()}`;

  attempts += 1;

  if (ledger.has(key)) {
    logLines.push(`attempt ${attempts}  key=${key}  -> duplicate, no write, 200`);
    renderIdem(
      `The key <code>${key}</code> is already in the ledger. Convex writes nothing and still returns <code>200</code>, so n8n stops retrying. <code>reminderCount</code> stays at ${reminderCount}.`,
      false,
    );
    return;
  }

  ledger.add(key);
  applied += 1;
  reminderCount += 1;
  logLines.push(`attempt ${attempts}  key=${key}  -> applied, reminderCount=${reminderCount}`);

  renderIdem(
    mode === "derived"
      ? `First delivery for today. The key is derived from the loan and the date, so every retry today produces this same key.`
      : `A fresh random key, so this looks like a brand new reminder. Press again and watch <code>reminderCount</code> climb. This is the bug.`,
    true,
  );
}

/* ------------------------------------------------------------------ */
/* wiring                                                              */
/* ------------------------------------------------------------------ */

function init() {
  fillSelect(
    $("actor") as HTMLSelectElement,
    Object.entries(ACTORS).map(([k, v]) => [k, v.label]),
  );
  fillSelect(
    $("action") as HTMLSelectElement,
    Object.entries(ACTIONS).map(([k, v]) => [k, v.label]),
  );
  (($("actor") as HTMLSelectElement).value = "cleo"),
    (($("action") as HTMLSelectElement).value = "decide");

  for (const id of ["actor", "action", "status"]) {
    $(id).addEventListener("change", renderRbac);
  }
  renderRbac();

  ($("body") as HTMLTextAreaElement).value = DEFAULT_BODY;
  $("btn-sign").addEventListener("click", () => void doSign());
  $("btn-verify").addEventListener("click", () => void doVerify());

  $("btn-tamper").addEventListener("click", () => {
    const el = $("body") as HTMLTextAreaElement;
    el.value = el.value.includes("Hedge trimmer")
      ? el.value.replace("Hedge trimmer", "Chainsaw")
      : el.value.replace("Chainsaw", "Hedge trimmer");
    void doVerify({ label: "The body was changed after signing" });
  });

  $("btn-replay").addEventListener("click", () => {
    const ts = Number(($("ts") as HTMLInputElement).value);
    if (!ts) {
      hmacOut(false, "Nothing to verify", "Press <strong>Sign it</strong> first.");
      return;
    }
    void doVerify({
      now: ts + 6 * 60 * 1000,
      label: "Captured and replayed six minutes later",
    });
  });

  $("btn-wrongkey").addEventListener("click", () => {
    void doVerify({
      secretOverride: "f".repeat(64),
      label: "Signed with a secret we do not share",
    });
  });

  $("btn-deliver").addEventListener("click", deliver);
  $("btn-reset").addEventListener("click", () => {
    ledger.clear();
    attempts = 0;
    applied = 0;
    reminderCount = 0;
    logLines.length = 0;
    $("idem-out").className = "verdict";
    $("idem-out").innerHTML = "";
    renderIdem();
  });
  renderIdem();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
