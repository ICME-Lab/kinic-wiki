import type { Identity } from "@icp-sdk/core/agent";
import { createSkillRegistryPackage } from "@kinic/vfs-client-core/skill-registry-package";
import { readNode, writeNodeAuthenticated } from "@/lib/vfs-client";
import { ensureParentFoldersAuthenticated } from "@/lib/vfs-folders";

export type { SkillPackageFile, SkillPackageInput } from "@kinic/vfs-client-core/skill-registry-package";

export const { upsertSkillPackage, importPublicGitHubSkill } =
  createSkillRegistryPackage<Identity>({
    readNode,
    writeNodeAuthenticated,
    ensureParentFoldersAuthenticated
  });
