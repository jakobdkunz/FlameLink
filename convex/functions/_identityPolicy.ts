import { ConvexError } from "convex/values";

export function manualManagementEnabled() {
  return process.env.MANUAL_USER_MANAGEMENT_ENABLED === "true";
}

export function requireManualManagement() {
  if (!manualManagementEnabled()) {
    throw new ConvexError("This roster is managed by Canvas.");
  }
}

export type NameSource = "workos" | "sso" | "canvas" | "manual";

const priority: Record<NameSource, number> = {
  manual: 0,
  workos: 1,
  sso: 2,
  canvas: 3,
};

export function nameUpdate(
  current: { firstName: string; lastName: string; nameSource?: NameSource },
  incoming: { firstName: string; lastName: string; source: NameSource },
) {
  const firstName = incoming.firstName.trim();
  const lastName = incoming.lastName.trim();
  if ((!firstName && !lastName) || firstName.length > 100 || lastName.length > 100) return {};
  if (current.nameSource && priority[incoming.source] < priority[current.nameSource]) return {};
  if (current.firstName === firstName && current.lastName === lastName && current.nameSource === incoming.source) return {};
  return { firstName, lastName, nameSource: incoming.source };
}
