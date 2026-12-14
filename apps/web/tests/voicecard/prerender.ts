import { makeDynamicHangingPromise } from "next/dist/server/dynamic-rendering-utils";

// The error that Next.js rejects a prerender's unfinished fetch() with when
// the prerender ends, made by Next.js itself.
export async function prerenderEnded(): Promise<Error> {
  const controller = new AbortController();
  controller.abort();
  return makeDynamicHangingPromise<never>(controller.signal, "/card/[id]", "fetch()").then(
    () => {
      throw new Error("Next.js did not reject the request.");
    },
    (error: Error) => error,
  );
}
