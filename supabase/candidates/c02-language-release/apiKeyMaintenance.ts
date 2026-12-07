// Private operator helper only. Not imported by a runtime, client or deployed RPC.
import { randomBytes, randomUUID } from "node:crypto";

const PROJECT = "jajzwkfwuoxkvisvznet";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export type LanguageKeyOperation = { scope: string; requestId: string; operation: "stage" | "activate" | "revoke";
  keyId: string; expectedActiveId: string | null; reasonCode: string };
export type LanguageKeyReceipt = LanguageKeyOperation & { format: "kurdlove.language-key-receipt.v1";
  previousActiveId: string | null; activeId: string | null; recordedAt: string };
export type LanguageKeyMaintenanceConnection = { query(sql: string, parameters?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> };

export function generateLanguageProducerKey() {
  return { keyId: randomUUID(), key: randomBytes(32) };
}

const PREFLIGHT = `select current_database() as database,current_user as role,
  current_setting('kurdlove.c02.target_ref',true) as project,
  current_setting('transaction_read_only') as read_only,
  current_setting('log_statement') as statements,
  current_setting('log_min_error_statement') as error_statements,
  current_setting('log_parameter_max_length') as parameters,
  current_setting('log_parameter_max_length_on_error') as error_parameters,
  coalesce(current_setting('pgaudit.log_parameter',true),'off') as audit_parameters,
  exists(select 1 from pg_stat_ssl where pid=pg_backend_pid() and ssl) as tls`;
const MUTATION = "select language_release_api_private.manage_key($1,$2::uuid,$3,$4::uuid,$5::uuid,$6,$7::bytea) as receipt";

function validate(input: LanguageKeyOperation, bytes?: Uint8Array) {
  const keys = ["scope", "requestId", "operation", "keyId", "expectedActiveId", "reasonCode"];
  if (!input || typeof input !== "object" || Object.keys(input).length !== keys.length || keys.some(key => !Object.hasOwn(input, key)) ||
    typeof input.scope !== "string" || !/^[a-f0-9]{64}$/.test(input.scope) || !UUID.test(input.requestId) || !UUID.test(input.keyId) ||
    (input.expectedActiveId !== null && !UUID.test(input.expectedActiveId)) || !["stage", "activate", "revoke"].includes(input.operation) ||
    typeof input.reasonCode !== "string" || !/^[A-Z][A-Z0-9_]{2,63}$/.test(input.reasonCode) ||
    (input.operation === "stage" ? !(bytes instanceof Uint8Array) || bytes.byteLength !== 32 || !bytes.some(value => value !== 0) : bytes !== undefined)) {
    throw new Error("C02_INVALID_KEY_OPERATION");
  }
}

export async function maintainLanguageProducerKey(connection: LanguageKeyMaintenanceConnection,
  input: LanguageKeyOperation, bytes?: Uint8Array): Promise<Omit<LanguageKeyReceipt, "expectedActiveId">> {
  validate(input, bytes);
  const command = { ...input }, secret = bytes ? Buffer.from(bytes) : null;
  let sent = false;
  try {
    // Caller supplies one dedicated, certificate-verified TLS session. Never use a
    // shared pool, query tracer, SQL console, environment/argv secret or automatic retry.
    const result = await connection.query(PREFLIGHT), row = result.rows[0];
    if (result.rows.length !== 1 || !row || row.database !== "postgres" || row.role !== "postgres" || row.project !== PROJECT ||
        row.read_only !== "off" || row.statements !== "none" || row.error_statements !== "panic" ||
        row.parameters !== "0" || row.error_parameters !== "0" || row.audit_parameters !== "off" || row.tls !== true) {
      throw new Error();
    }
    sent = true;
    const changed = await connection.query(MUTATION, [command.scope, command.requestId, command.operation,
      command.keyId, command.expectedActiveId, command.reasonCode, secret]);
    const receipt = changed.rows[0]?.receipt as Record<string, unknown> | undefined;
    const keys = ["format", "scope", "requestId", "operation", "keyId", "previousActiveId", "activeId", "reasonCode", "recordedAt"];
    const activeId = command.operation === "activate" ? command.keyId :
      command.operation === "revoke" && command.keyId === command.expectedActiveId ? null : command.expectedActiveId;
    if (changed.rows.length !== 1 || !receipt || typeof receipt !== "object" || Object.keys(receipt).length !== keys.length ||
      keys.some(key => !Object.hasOwn(receipt, key)) || receipt.format !== "kurdlove.language-key-receipt.v1" ||
      receipt.scope !== command.scope || receipt.requestId !== command.requestId || receipt.operation !== command.operation ||
      receipt.keyId !== command.keyId || receipt.previousActiveId !== command.expectedActiveId || receipt.activeId !== activeId ||
      receipt.reasonCode !== command.reasonCode || typeof receipt.recordedAt !== "string" || !Number.isFinite(Date.parse(receipt.recordedAt))) throw new Error();
    return { ...receipt } as Omit<LanguageKeyReceipt, "expectedActiveId">;
  } catch {
    // Even a transport error may follow a committed transaction. Explicitly replay
    // the same request ID/intent; never infer rollback or switch to a new key ID.
    throw new Error(sent ? "C02_KEY_OPERATION_UNCONFIRMED" : "C02_KEY_OPERATION_UNAVAILABLE");
  } finally { secret?.fill(0); }
}
