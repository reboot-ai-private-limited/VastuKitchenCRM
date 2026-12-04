/** A sidebar group is open unless the user folded it (folds are kept in memory, so a reload resets them). */
export const groupOpen = (group: string, collapsed: ReadonlySet<string>): boolean => !collapsed.has(group);
