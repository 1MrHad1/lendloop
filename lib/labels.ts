export const CATEGORIES = [
  "power_tools",
  "garden",
  "kitchen",
  "camping",
  "automotive",
  "other",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  power_tools: "Power tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  automotive: "Automotive",
  other: "Other",
};

export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const CONDITION_LABEL: Record<Condition, string> = {
  new: "As new",
  good: "Good",
  fair: "Fair",
  worn: "Well used",
};

export const STATUS_LABEL: Record<string, string> = {
  requested: "Awaiting decision",
  approved: "On loan",
  declined: "Declined",
  returned: "Returned",
};

export function timeAgo(ts: number): string {
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

export const AUTOMATION_LABEL: Record<string, string> = {
  request_notified: "Request notification sent",
  status_notified: "Status notification sent",
  reminder_sent: "Reminder sent",
  reminder_failed: "Automation failed",
};
