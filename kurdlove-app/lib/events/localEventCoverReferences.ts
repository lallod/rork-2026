// Draft scopes and recovery copies contain nested, serialized JSON. Decode those
// values structurally too; an image reference must match the complete URI.
export function storedEventCoverReferences(key: string, raw: string, managed: (uri: string) => boolean) {
  const references = new Set<string>();
  let complete = true;
  const pending: unknown[] = [];
  try { pending.push(JSON.parse(raw)); }
  catch { complete = false; pending.push(raw); }
  for (const prefix of ["kurdlove:chat-draft:v1:", "kurdlove:chat-draft-backup:v1:"]) {
    if (key.startsWith(prefix)) pending.push(key.slice(prefix.length));
  }
  let visited = 0;
  while (pending.length) {
    if (++visited > 100000) throw new Error("Could not save cover");
    const value = pending.pop();
    if (typeof value === "string") {
      if (managed(value)) references.add(value);
      else if (/^[\s]*[\[{\"]/.test(value)) {
        try {
          const decoded: unknown = JSON.parse(value);
          if (decoded !== value) pending.push(decoded);
        } catch { complete = false; }
      }
    } else if (Array.isArray(value)) pending.push(...value);
    else if (value && typeof value === "object") pending.push(...Object.values(value));
  }
  return { references: [...references], complete };
}
