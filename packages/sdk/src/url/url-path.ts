/**
 * Request paths and urls built from values that may hold what a url treats specially
 * (`/`, `?`, `#`, `%`, spaces): an id, a name, a query value. Every interpolation is encoded
 * unless it says otherwise, so a value cannot leave its segment because one call site forgot to
 * encode it.
 *
 * Effect has no such builder: `HttpApiClient` encodes `:param` paths only for endpoints declared
 * through `HttpApi`, and `Url.setPathname` leaves `/`, `?`, and `#` as they are.
 */

class Raw {
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }
}

class Segments {
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }
}

export type Part = string | number | Raw | Segments;

/** Inserted as it is: a base url, a host, or a path built or answered elsewhere. */
export const raw = (text: string): Raw => new Raw(text);

/**
 * A value that is itself several segments, `owner/repo`: each `/`-separated segment is encoded
 * and the slashes stay.
 */
export const segments = (path: string): Segments => new Segments(path);

const encode = (part: Part): string => {
  if (part instanceof Raw) {
    return part.text;
  }
  if (part instanceof Segments) {
    return part.path.split('/').map(encodeURIComponent).join('/');
  }
  return encodeURIComponent(part);
};

/** `` make`/sessions/${id}/files/${name}` ``: every interpolation encoded as one segment. */
export const make = (literals: TemplateStringsArray, ...parts: ReadonlyArray<Part>): string =>
  parts.reduce<string>(
    (url, part, index) => `${url}${encode(part)}${literals[index + 1] ?? ''}`,
    literals[0] ?? '',
  );
