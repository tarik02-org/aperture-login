/**
 * The session id in what a person pastes: a bare id, or any Aperture link to the session, whose
 * path names it after `sessions` (`…/sessions/<id>`, `/n/<node>/sessions/<id>/…`).
 */
export const parseSessionRef = (input: string): string | undefined => {
  const value = input.trim();
  const url = URL.parse(value);
  if (url === null) {
    return value === '' || value.includes('/') ? undefined : value;
  }
  const segments = url.pathname.split('/');
  const id = segments[segments.indexOf('sessions') + 1];
  return segments.includes('sessions') && id !== undefined && id !== '' ? id : undefined;
};
