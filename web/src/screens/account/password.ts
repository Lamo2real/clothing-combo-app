// The user pool's password rules (infra/modules/auth), checked before asking the server.
export const PASSWORD_HINT = "At least 10 characters, with a lowercase letter, a number and a symbol.";
/** Lets password managers make a password that will be accepted. */
export const PASSWORD_RULES = "minlength: 10; required: lower; required: digit; required: special;";

export function passwordProblem(password: string): string | undefined {
  if (password.length < 10) return "Use at least 10 characters.";
  if (!/[a-z]/.test(password)) return "Add a lowercase letter.";
  if (!/[0-9]/.test(password)) return "Add a number.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Add a symbol, such as ! or -.";
  return undefined;
}

export const emailProblem = (email: string) => (/^\S+@\S+\.\S+$/.test(email.trim()) ? undefined : "Enter your full email address.");
