export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Everything wrong with a new password, in display order; empty when it is acceptable.
 * Pure, so the server enforces it and the form can describe it with the same rules.
 */
export function passwordProblems(password: string, username: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters.`);
  if (password.length > PASSWORD_MAX_LENGTH) problems.push(`Use no more than ${PASSWORD_MAX_LENGTH} characters.`);
  const name = username.trim().toLowerCase();
  if (name && password.toLowerCase().includes(name)) problems.push("Don't include your username.");
  return problems;
}
