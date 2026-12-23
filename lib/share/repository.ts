import type { NewShareLink, Opened, SharedFile, ShareLink } from "./types";

/** Links of a project, for Admin and its manager. */
export interface ShareRepository {
  /** true: links open only in this browser (demo). */
  readonly localOnly: boolean;
  list(projectId: string): Promise<ShareLink[]>;
  /** The token is given this once; only its hash is stored. */
  create(projectId: string, input: NewShareLink): Promise<{ link: ShareLink; token: string }>;
  revoke(projectId: string, id: string): Promise<void>;
  reset?(): Promise<void>;
}

/** What the page behind a link can do. No sign-in. */
export interface ShareVisitor {
  open(token: string): Promise<Opened>;
  /** null: unlocked. Otherwise what to tell the visitor. */
  unlock(token: string, password: string): Promise<string | null>;
  /** Address of a file, for a picture or a link. */
  fileUrl(token: string, file: SharedFile, save?: boolean): Promise<string | null>;
}
