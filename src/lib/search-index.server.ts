/** CONTRACT STUB: the search work owns this file and replaces it. Signatures must stay. */
import type { ClientSession, ObjectId } from "mongodb";

/** Records that this account must be (re)indexed or removed. Safe to call repeatedly. */
export async function enqueueSearchSync(_userId: ObjectId, _session?: ClientSession): Promise<void> {}

/** Processes jobs that are due. Never throws. */
export async function runDueSearchJobs(_limit?: number): Promise<void> {}
