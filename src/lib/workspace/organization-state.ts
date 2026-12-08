import type { ProjectStatus } from "../../types/github/repository.ts";

export type OrganizationMode = "manual" | "ai";

/** Legacy workspaces default to manual; AI mode requires saved recommendations. */
export function normalizeOrganizationMode(value:unknown, hasRecommendations=true):OrganizationMode {
  return value==="ai"&&hasRecommendations?"ai":"manual";
}

export function resetOrganizationStatuses<T extends {archived:boolean;status:ProjectStatus}>(repositories:T[]):T[] {
  return repositories.map(repo=>({...repo,status:repo.archived?"On hold":"Not assessed"}));
}
