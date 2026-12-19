export type Role = "user" | "admin";
export type PostStatus = "pending" | "approved" | "rejected";

export type Profile = {
  id: string;
  email: string;
  name: string | null;
  batch: string;
  role: Role;
  group_name: string | null; // e.g. "A"; null until picked
  groups: string[]; // groups this batch is split into; empty = none
};

export type Post = {
  id: string;
  title: string;
  url: string;
  note: string | null;
  deadline: string | null; // ISO; null = TBA
  status: PostStatus;
  reject_reason: string | null;
  batch: string;
  audience: string; // "all" or a group, e.g. "A"
  offering_id: string | null; // its course; null = general
  offering?: { courses: { name: string } | null } | null; // when fetched with POST_FIELDS
  author_id: string | null;
  author_name: string | null;
  created_at: string;
  updated_at: string;
  approved_at: string | null;
  approved_by: string | null;
};
