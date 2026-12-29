import { companyName, titleOf } from "./stage";
import type { Application, CollectionName, PickEntry, RecordSets } from "./types";

/** The records, and for each of these ids that is not among them a stand-in with that name. For a list that can still lack
 * something: what a record points to is not gone then, it has only not come in yet. It is to be shown and never to be stored.
 * The same object comes back when nothing is missing. */
export function withNotLoaded<T extends { id: string; name: string }>(records: Record<string, T>, ids: Iterable<string>, name: string): Record<string, T> {
  const missing = [...new Set(ids)].filter((id) => !Object.hasOwn(records, id));
  if (missing.length === 0) return records;
  // A page reads no more of such a record than its name.
  return { ...records, ...Object.fromEntries(missing.map((id) => [id, { id, name } as T])) };
}

/** What the page saw go of each list, see `StoreState.gone`. */
type Gone = Record<CollectionName, ReadonlySet<string>>;

/** Whether the storage itself has answered for each list, whether a restore runs, and what the page saw go. */
type News<L extends CollectionName> = { fromServer: Pick<Record<CollectionName, boolean>, L>; restoring: boolean; gone: Pick<Gone, L> };
/** Lists as a page has them. Before the storage has answered, a list can be the browser's own copy, which is old, or a part. While a
 * restore runs, it can lack what that still brings. */
export type Lists<L extends CollectionName> = Pick<RecordSets, L> & News<L>;

/** Whether a record that this list lacks can still come. It cannot once the storage has answered and no restore runs, or once the page
 * itself saw it go. */
const canCome = <L extends CollectionName>({ fromServer, restoring, gone }: News<L>, list: L, id: string): boolean =>
  (restoring || !fromServer[list]) && !gone[list].has(id);

/** Whether a record that is pointed to by this id is missing and can still come. For no id, none is coming. */
export const isOnItsWay = <L extends CollectionName>(state: Lists<L>, list: L, id: string | undefined): boolean =>
  !!id && !Object.hasOwn(state[list], id) && canCome(state, list, id);

export const COMPANY_NOT_LOADED = "Company not loaded";

/** `companyName` for a page, where "?" says that a company is gone. The names are only for showing: whoever sorts, searches, writes
 * or sends one reads the record. */
export const companyLabel = (state: Lists<"companies">, id: string | undefined): string =>
  isOnItsWay(state, "companies", id) ? COMPANY_NOT_LOADED : companyName(state.companies, id);

/** What a page calls a job: its company and its role, each "?" where it has none. */
export const appLabel = (state: Lists<"companies">, app: Application): string => `${companyLabel(state, app.companyId)} · ${titleOf(app)}`;

/** `appLabel` for the job that another record points to. */
export function appLabelOf(state: Lists<"applications" | "companies">, id: string): string {
  const app = state.applications[id];
  if (app) return appLabel(state, app);
  return isOnItsWay(state, "applications", id) ? "Application not loaded" : "(deleted application)";
}

/** What a table sorts `appLabelOf` by: nothing while the job or its company has not come in yet, which stands last. */
export function appSortKey(state: Lists<"applications" | "companies">, id: string): string {
  const app = state.applications[id];
  const isComing = app ? isOnItsWay(state, "companies", app.companyId) : isOnItsWay(state, "applications", id);
  return isComing ? "" : appLabelOf(state, id);
}

/** The choices of a field, and one more with this name for the chosen record while that is on its way. It has the id that is
 * stored, so choosing it changes nothing. */
export function withOnItsWay<L extends CollectionName>(options: PickEntry[], state: Lists<L>, list: L, id: string | undefined, name: string): PickEntry[] {
  if (!id || !isOnItsWay(state, list, id) || options.some((o) => o.id === id)) return options;
  return [...options, { id, label: name }];
}

/** What a record of each list is called as a title, and in a sentence, and what all of them are called. */
const CALLED: Record<CollectionName, [title: string, inWords: string, all: string]> = {
  applications: ["Application", "application", "applications"], companies: ["Company", "company", "companies"], contacts: ["Contact", "contact", "contacts"],
  assets: ["Asset", "asset", "assets"], answers: ["Answer", "answer", "answers"], interviews: ["Round", "interview round", "interviews"], prep: ["Prep item", "item", "prep items"],
};

/** What a page says in place of a list that is not there, or that a restore still writes. `called`: another word for its records. */
export const missingList = ({ readOnly, restoring }: { readOnly: boolean; restoring: boolean }, list: CollectionName, called = CALLED[list][2]): string =>
  restoring ? `A restore is running. The ${called} show here as they come back.` : `The ${called} ${readOnly ? "could not be loaded" : "have not arrived yet"}.`;

/** What it says there while a restore runs, where one line in a narrow column has to be enough. */
export const stillBrings = (list: CollectionName, called = CALLED[list][2]): string => `A restore still brings the ${called}.`;

/** What a page says in place of "none" of a list that has records but failed to load: they are from before. */
export const latestMissing = (list: CollectionName): string => `The latest ${CALLED[list][2]} could not be loaded.`;

/** This sentence, such as "Nothing is due today.", with how far it holds before the storage has said so: until more comes, or only
 * for what there is, once the storage has failed and nothing more comes. */
export const soFar = ({ readOnly, restoring }: { readOnly: boolean; restoring: boolean }, sentence: string): string =>
  sentence.replace(/\.$/, readOnly && !restoring ? " in what could be loaded." : " so far.");

/** What a search or a filter says that finds nothing, before the storage has said that there is nothing. */
export const noMatchesYet = ({ readOnly }: { readOnly: boolean }): string =>
  `No matches so far. ${readOnly ? "Some records could not be loaded." : "Not all records have arrived yet."}`;

/** Why nobody can say yet that no record names this one. A drawer says it in place of "none", and its button Delete waits for it.
 * `list`: only the records of this one are meant, such as those that a page counts. */
export function notAllHere({ readOnly, restoring }: { readOnly: boolean; restoring: boolean }, list?: CollectionName): string {
  const called = list ? CALLED[list][2] : "records";
  if (restoring) return `A restore is running. Not all ${called} are back yet.`;
  return readOnly ? `Some ${called} could not be loaded.` : `Not all ${called} have arrived yet.`;
}

/** The record that an address names, if there is one. A name that every object of JavaScript has, such as "constructor", names none. */
export const recordAt = <T>(list: Record<string, T>, id: string): T | undefined => (Object.hasOwn(list, id) ? list[id] : undefined);

/** What the drawer of the record with this id says when its list lacks that record. */
export function missingRecord(state: News<CollectionName> & { readOnly: boolean }, list: CollectionName, id: string): { title: string; why: string } {
  const [title, inWords] = CALLED[list];
  if (!canCome(state, list, id)) return { title: `${title} not found`, why: `This ${inWords} no longer exists.` };
  if (state.restoring) return { title: `${title} not loaded`, why: `A restore is running. If this ${inWords} comes back, it shows here.` };
  return { title: `${title} not loaded`, why: `This ${inWords} ${state.readOnly ? "could not be loaded. Reload the page to try again." : "has not arrived yet. It shows here as soon as it does."}` };
}
