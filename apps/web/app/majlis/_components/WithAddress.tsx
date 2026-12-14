import { Fragment } from "react";

const SLOT = "{address}";

/**
 * Fills {address} in a sentence. The address stays left to right inside an
 * Arabic sentence, so a host such as 127.0.0.1:3100 keeps its order. A long
 * address breaks after a slash rather than inside a word.
 */
export function WithAddress({ text, address }: { text: string; address: string }) {
  const at = text.indexOf(SLOT);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <bdi dir="ltr">
        {address.split("/").map((part, index) => (
          <Fragment key={index}>
            {index > 0 ? (
              <>
                /<wbr />
              </>
            ) : null}
            {part}
          </Fragment>
        ))}
      </bdi>
      {text.slice(at + SLOT.length)}
    </>
  );
}
