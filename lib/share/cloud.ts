import { callApi } from "@/lib/supabase/client";
import { unlockMessage } from "./messages";
import type { ShareRepository, ShareVisitor } from "./repository";
import type { Opened, ShareLink, Unlocked } from "./types";

const API = "/api/share-links";
export const cloudShareRepo: ShareRepository = {
  localOnly: false,
  list: async (projectId) => (await callApi<{ links: ShareLink[] }>(API, { action: "list", projectId })).links,
  create: (projectId, link) => callApi(API, { action: "create", projectId, link }),
  revoke: async (projectId, id) => void (await callApi(API, { action: "revoke", projectId, id })),
};

const base = (token: string) => `/api/share/${encodeURIComponent(token)}`;
async function ask<T>(token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(base(token), { cache: "no-store", ...init });
  if (!res.ok) throw new Error("This page could not be loaded. Please try again.");
  return res.json() as Promise<T>;
}
export const cloudVisitor: ShareVisitor = {
  open: (token) => ask<Opened>(token),
  unlock: async (token, password) => unlockMessage(await ask<Unlocked>(token, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) })),
  fileUrl: async (token, file, save) => `${base(token)}/file/${encodeURIComponent(file.id)}${save ? "?save=1" : ""}`,
};
