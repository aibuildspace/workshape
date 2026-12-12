import type { Role } from "./accounts";

export const roleLabel: Record<Role, string> = {
  employee: "Employee", manager: "Manager", hr: "HR reviewer", function_owner: "HR function owner",
};

const generatedAddress = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}@example\.invalid$/i;

export function displayAccountEmail(email: string | null | undefined) {
  return email && !generatedAddress.test(email) ? email : null;
}
