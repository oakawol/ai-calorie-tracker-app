export function firstNameFrom(fullName: string): string {
  return fullName.trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{M}'’-]/gu, '').slice(0, 24) ?? '';
}
