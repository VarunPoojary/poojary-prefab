"use client";

import { useState } from "react";
import { ErrorList, useUserName } from "@/components/crm/ui";
import { PhotoPicker } from "@/components/files/Files";
import { Button, Select, TextArea, TextField } from "@/components/ui/fields";
import type { PhotoRef } from "@/lib/files";
import type { Assignee, SnagFields } from "@/lib/quality";
import { PRIORITIES } from "@/lib/quality/rules";
import { useAssigneeName } from "./bits";

export interface People {
  team: string[];
  parties: { id: string; name: string }[];
}
const keyOf = (a: Assignee | null) => (a ? `${a.type}:${a.id}` : "");

/** To raise a snag, or to change one (initial). children = where it is. */
export function SnagForm({ initial, title: suggested = "", people, busy, issues, onSave, onCancel, children }: {
  initial?: SnagFields;
  /** Suggested text, e.g. the checklist question that failed. */
  title?: string;
  people: People;
  busy: boolean;
  issues: string[];
  onSave: (fields: SnagFields, photos: PhotoRef[]) => void;
  onCancel?: () => void;
  children?: React.ReactNode;
}) {
  const userName = useUserName();
  const assigneeName = useAssigneeName();
  const [fields, setFields] = useState<SnagFields>(initial ?? { title: suggested, description: "", priority: "medium", assignee: null, dueDate: "" });
  const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const set = (patch: Partial<SnagFields>) => setFields((f) => ({ ...f, ...patch }));
  const options = new Map<string, { label: string; assignee: Assignee | null }>([["", { label: "Nobody yet", assignee: null }]]);
  for (const id of people.team) options.set(`member:${id}`, { label: userName(id), assignee: { type: "member", id } });
  for (const x of people.parties) options.set(`party:${x.id}`, { label: `${x.name} (external)`, assignee: { type: "party", ...x } });
  // Someone who has left the project since.
  const old = initial?.assignee ?? null;
  if (old && !options.has(keyOf(old))) options.set(keyOf(old), { label: `${assigneeName(old)} (no longer on the project)`, assignee: old });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(fields, photos);
      }}
    >
      <TextField label="What is wrong" required value={fields.title} onChange={(title) => set({ title })} placeholder="e.g. Two bolts missing at the splice" />
      {initial ? null : <PhotoPicker photos={photos} onChange={setPhotos} />}
      {children}
      <Select label="Priority" value={fields.priority} onChange={(priority) => set({ priority })} options={PRIORITIES} />
      <Select
        label="To be fixed by"
        value={keyOf(fields.assignee)}
        onChange={(key: string) => set({ assignee: options.get(key)?.assignee ?? null })}
        options={[...options].map(([value, o]) => ({ value, label: o.label }))}
      />
      <TextField label="Due date" type="date" value={fields.dueDate} onChange={(dueDate) => set({ dueDate })} />
      <TextArea label="Details" rows={2} value={fields.description} onChange={(description) => set({ description })} />
      <ErrorList issues={issues} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={busy || !fields.title.trim()}>
          {initial ? "Save changes" : "Raise snag"}
        </Button>
        {onCancel ? <Button onClick={onCancel}>Cancel</Button> : null}
      </div>
    </form>
  );
}
