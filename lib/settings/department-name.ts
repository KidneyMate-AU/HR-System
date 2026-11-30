/** A to-one embed (`departments(name)`) may be typed as an object or a one-element array. */
export function embeddedDepartmentName(
  dept: { name: string } | { name: string }[] | null | undefined,
): string | undefined {
  return Array.isArray(dept) ? dept[0]?.name : (dept?.name ?? undefined);
}
