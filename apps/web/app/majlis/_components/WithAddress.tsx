const SLOT = "{address}";

/**
 * Fills {address} in a sentence. The address stays left to right inside an
 * Arabic sentence, so a host such as 127.0.0.1:3100 keeps its order.
 */
export function WithAddress({ text, address }: { text: string; address: string }) {
  const at = text.indexOf(SLOT);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <bdi dir="ltr">{address}</bdi>
      {text.slice(at + SLOT.length)}
    </>
  );
}
