import type { Identity } from "@icp-sdk/core/agent";
import { createSkillRegistryOperations } from "@kinic/vfs-client-core/skill-registry-operations";
import { readNode, writeNodeAuthenticated } from "@/lib/vfs-client";
import { ensureParentFoldersAuthenticated } from "@/lib/vfs-folders";

export type { RunOutcome, SkillStatus } from "@kinic/vfs-client-core/skill-registry-operations";

export const { updateSkillStatus, recordSkillRun, recordSkillEvent } =
  createSkillRegistryOperations<Identity>({
    readNode,
    writeNodeAuthenticated,
    ensureParentFoldersAuthenticated
  });
