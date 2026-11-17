type WorkerScope = { limit: number; jobId: string | null };

export function parseWorkerScope(body: unknown): WorkerScope {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid worker request");
  const input = body as Record<string, unknown>;
  if (Object.keys(input).some((key) => key !== "limit" && key !== "job_id")) throw new Error("Unknown worker option");
  const scoped = Object.hasOwn(input, "job_id");
  if (scoped && (typeof input.job_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.job_id))) {
    throw new Error("Invalid job ID");
  }
  const limit = Object.hasOwn(input, "limit") ? input.limit : (scoped ? 1 : 20);
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 50 || (scoped && limit !== 1)) {
    throw new Error("Invalid worker limit");
  }
  return { limit, jobId: scoped ? (input.job_id as string).toLowerCase() : null };
}

export function assertClaimedScope(rows: unknown, idField: "request_id" | "queue_id", jobId: string | null): void {
  if (!Array.isArray(rows)) throw new Error("Invalid worker claim");
  // Validate the entire batch before the first irreversible storage/Auth request.
  if (jobId !== null && (rows.length > 1 || rows.some((row) => !row || row[idField] !== jobId))) {
    throw new Error("Worker claim is outside the requested scope");
  }
}
