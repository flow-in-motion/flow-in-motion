import { safeRequestUrl } from './safe-request-url';

describe('safeRequestUrl', () => {
  it('removes invitation tokens and query strings from preview and acceptance URLs', () => {
    expect(safeRequestUrl('/api/v1/invitations/secret-token?key=secret')).toBe(
      '/api/v1/invitations/[Redacted]',
    );
    expect(
      safeRequestUrl('/api/v1/invitations/secret-token/accept?x=secret'),
    ).toBe('/api/v1/invitations/[Redacted]/accept');
  });
  it('retains useful ordinary paths without logging query parameters', () => {
    expect(safeRequestUrl('/api/v1/projects?page=1&token=secret')).toBe(
      '/api/v1/projects',
    );
    expect(safeRequestUrl(undefined)).toBeUndefined();
  });
});
