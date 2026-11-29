const generatedAddress = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}@example\.invalid$/i;

export function displayAccountEmail(email: string | null | undefined) {
  return email && !generatedAddress.test(email) ? email : null;
}
