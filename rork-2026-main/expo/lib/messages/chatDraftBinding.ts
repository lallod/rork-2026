export type ChatDraftBinding = { scope: string; generation: string; preserveText?: true };

export function isChatDraftBinding(value: unknown, userId?: string, recipientId?: string, project?: string): value is ChatDraftBinding {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const binding = value as Partial<ChatDraftBinding>;
  if (binding.preserveText !== undefined && binding.preserveText !== true) return false;
  if (typeof binding.scope !== "string" || typeof binding.generation !== "string"
    || !/^[a-zA-Z0-9-]{1,128}$/.test(binding.generation)) return false;
  try {
    const parts: unknown = JSON.parse(binding.scope);
    if (!Array.isArray(parts) || ![4, 5].includes(parts.length) || JSON.stringify(parts) !== binding.scope
      || !["live", "local"].includes(parts[0]) || typeof parts[1] !== "string"
      || !parts[1] || parts[1].length > 256 || parts[1].trim() !== parts[1]
      || typeof parts[2] !== "string" || !parts[2] || typeof parts[3] !== "string") return false;
    if (parts.length === 5 && (typeof parts[4] !== "string" || !parts[4] || parts[4].length > 2048 || parts[4].trim() !== parts[4])) return false;
    if (project !== undefined && (parts.length !== 5 || parts[4] !== project)) return false;
    if (userId !== undefined && (parts[0] !== "live" || parts[1] !== userId)) return false;
    return recipientId === undefined || parts[2] === recipientId
      || (parts[2].startsWith("service:") && parts[2].length > `service::${recipientId}`.length
        && parts[2].endsWith(`:${recipientId}`));
  } catch { return false; }
}
