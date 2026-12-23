"use client";

import { X } from "lucide-react";
import { useState } from "react";
import { ErrorList, useUserName } from "@/components/crm/ui";
import { PhotoPicker } from "@/components/files/Files";
import { Button, Select, TextArea } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { useAuth } from "@/lib/auth/AuthProvider";
import type { EntryInput, SiteContext } from "@/lib/drawings";
import type { PhotoRef } from "@/lib/files";
import { STAGES } from "@/lib/projects/config";
import type { StageKey } from "@/lib/projects/types";

/** Photos, a note, people to tell and the stage. children = where it is. */
export function EntryForm({ site, busy, problem, onSave, onCancel, children }: {
  site: SiteContext;
  busy: boolean;
  problem: string | null;
  onSave: (input: EntryInput) => void;
  onCancel?: () => void;
  children?: React.ReactNode;
}) {
  const { user } = useAuth();
  const userName = useUserName();
  const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [stage, setStage] = useState<StageKey | "">(site.stage ?? "");
  const others = site.team.filter((id) => id !== user?.id && !mentions.includes(id));
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ text, photos, mentions, stageKey: stage || null });
      }}
    >
      <PhotoPicker photos={photos} onChange={setPhotos} />
      <TextArea label="Note" rows={2} value={text} onChange={setText} placeholder="What should the team know?" />
      {children}
      <Select
        label="Stage"
        value={stage}
        onChange={setStage}
        options={[{ value: "" as const, label: "Not set" }, ...STAGES.filter((s) => site.stages.includes(s.key)).map((s) => ({ value: s.key, label: s.label }))]}
      />
      {others.length ? <Select label="Tell someone" value="" onChange={(id: string) => id && setMentions([...mentions, id])} options={[{ value: "", label: "Choose a team member" }, ...others.map((id) => ({ value: id, label: userName(id) }))]} /> : null}
      {mentions.length ? (
        <p className="flex flex-wrap gap-1.5">
          {mentions.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded-lg bg-sky-100 px-2 py-1 text-xs font-medium text-sky-800">
              @{userName(id)}
              <button type="button" aria-label={`Remove mention of ${userName(id)}`} onClick={() => setMentions(mentions.filter((x) => x !== id))}>
                <Icon icon={X} size={14} />
              </button>
            </span>
          ))}
        </p>
      ) : null}
      {problem ? <ErrorList issues={[problem]} /> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={busy || (!text.trim() && !photos.length)}>
          Save
        </Button>
        {onCancel ? <Button onClick={onCancel}>Cancel</Button> : null}
      </div>
    </form>
  );
}
