/**
 * What server actions return. Production builds replace the message of an error *thrown* by a server
 * action with a generic one, so anything the person should read is returned instead.
 */
export type ActionResult = { error?: string };

/** In the browser: turns a returned error back into a thrown one, so callers handle both kinds in one catch. */
export async function unwrap(result: Promise<ActionResult>): Promise<void> {
  const { error } = await result;
  if (error) throw new Error(error);
}
