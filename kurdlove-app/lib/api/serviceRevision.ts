import { withPublicationAccount, type PublicationAccount } from "./publicationAccount";
import { ServiceEditConflictError } from "./serviceEditing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REVISION = /^[a-f0-9]{32}$/;
export type ServiceRevisionState = { id: string; ownerId: string; name: string; status: "approved" | "pending"; revision: string };
const unavailable = () => new Error("Service editing is unavailable.");

function parse(value: unknown, id: string, ownerId: string): ServiceRevisionState {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw unavailable();
  const row = value as Record<string, unknown>;
  if (Object.keys(row).sort().join(",") !== "id,name,ownerId,revision,status" || row.id !== id || row.ownerId !== ownerId
    || typeof row.name !== "string" || !row.name.trim() || row.name.length > 160
    || (row.status !== "approved" && row.status !== "pending") || typeof row.revision !== "string" || !REVISION.test(row.revision)) throw unavailable();
  return { id, ownerId, name: row.name, status: row.status, revision: row.revision };
}

async function read(account: PublicationAccount, id: string) {
  account.assertCurrent();
  const { data, error } = await account.client.rpc("get_service_revision_state", { p_provider_id: id });
  account.assertCurrent();
  if (error) throw error;
  return parse(data, id, account.userId);
}

export async function fetchServiceRevision(id: string, userId: string): Promise<ServiceRevisionState> {
  if (!UUID.test(id) || !UUID.test(userId)) throw unavailable();
  return withPublicationAccount(userId, account => read(account, id));
}

export async function prepareServiceRevision(original: ServiceRevisionState): Promise<ServiceRevisionState> {
  if (!UUID.test(original.id) || !UUID.test(original.ownerId)) throw unavailable();
  parse(original, original.id, original.ownerId);
  return withPublicationAccount(original.ownerId, async account => {
    let writeError: unknown;
    if (original.status === "approved") {
      account.assertCurrent();
      try {
        const { error } = await account.client.rpc("prepare_service_revision", { p_provider_id: original.id, p_expected_revision: original.revision });
        account.assertCurrent();
        if (error) throw error;
      } catch (error) { writeError = error; }
    }
    account.assertCurrent();
    try {
      const saved = await read(account, original.id);
      if (saved.status === "pending") return saved;
      if (saved.revision !== original.revision || original.status === "pending") throw new ServiceEditConflictError();
    } catch (error) {
      account.assertCurrent();
      if (error instanceof ServiceEditConflictError) throw error;
      writeError ??= error;
    }
    if (writeError && typeof writeError === "object" && "code" in writeError && writeError.code === "40001") throw new ServiceEditConflictError();
    throw writeError ?? new Error("Could not open service editing.");
  });
}
