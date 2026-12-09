export type AuthRecoveryDisposition = "signed_out" | "retryable";

function errorFields(error: unknown) {
  if (!error || typeof error !== "object") return { status: null, code: "", message: String(error ?? "") };
  const candidate = error as { status?: unknown; code?: unknown; message?: unknown };
  return {
    status: typeof candidate.status === "number" ? candidate.status : null,
    code: typeof candidate.code === "string" ? candidate.code.toLowerCase() : "",
    message: typeof candidate.message === "string" ? candidate.message.toLowerCase() : "",
  };
}

export function classifyAuthRecoveryError(error: unknown): AuthRecoveryDisposition {
  const { status, code, message } = errorFields(error);
  if (status === 401) return "signed_out";
  if (["refresh_token_not_found", "refresh_token_already_used", "bad_jwt", "session_not_found"].includes(code)) {
    return "signed_out";
  }
  if (
    message.includes("invalid refresh token")
    || message.includes("refresh token not found")
    || message.includes("jwt expired")
    || message.includes("this account is unavailable")
  ) {
    return "signed_out";
  }
  return "retryable";
}

export function authEventAction(event: string, hasSession: boolean): "restore" | "signed_out" | "ignore" {
  if (event === "SIGNED_OUT") return "signed_out";
  if (hasSession && ["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED", "PASSWORD_RECOVERY"].includes(event)) {
    return "restore";
  }
  return "ignore";
}
