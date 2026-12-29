import type { Application } from "../../domain/types";
import type { ChangeOptions } from "../../store/repository";

/** A patch either replaces fields directly, or is computed from the current record --
 * required for any nested object/array (e.g. answerIds) so a stale render never clobbers
 * a concurrent change. See Repository.modify. */
export type AppPatch = Partial<Application> | ((current: Application) => Partial<Application>);
/** Saves a patch, and says whether it was saved. */
export type PatchApp = (patch: AppPatch, options?: ChangeOptions<Application>) => Promise<boolean>;
