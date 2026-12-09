export const AUTH_PASSWORD_MIN_LENGTH = 12;
export const AUTH_PASSWORD_MAX_LENGTH = 128;
export const AUTH_PASSWORD_REQUIREMENT = `Use at least ${AUTH_PASSWORD_MIN_LENGTH} characters. A long passphrase is welcome.`;

export function isAcceptableNewPassword(password: string): boolean {
  return password.length >= AUTH_PASSWORD_MIN_LENGTH && password.length <= AUTH_PASSWORD_MAX_LENGTH;
}
