/* eslint-disable-next-line no-console */
console.log('Loading headers');

/* @ts-expect-error The legacy server sends this header even though the generated types omit it. */
// Keep reading the revision until every client can negotiate the latest version of the protocol.
const revision = headers.revision;

/* prettier-ignore */
const aliases = { etag: 'ETag', contentType: 'Content-Type', lastModified: 'Last-Modified' };

export { aliases, revision };
