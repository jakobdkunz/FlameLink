import { v } from "convex/values";
import { query } from "../_generated/server";
import { manualManagementEnabled } from "./_identityPolicy";

export const get = query({
  args: {},
  returns: v.object({ manualManagement: v.boolean() }),
  handler: async () => ({ manualManagement: manualManagementEnabled() }),
});
