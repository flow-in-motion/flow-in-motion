import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  requestContextStorage,
  type RequestContext,
} from '../../db/request-context';
import { DataExportRepository } from './data-export.repository';

describe('DataExportRepository', () => {
  const repository = new DataExportRepository();

  it('requires the caller’s own request transaction before reading any data', async () => {
    const execute = jest.fn();
    const tx = { execute } as unknown as RequestContext['tx'];
    const read = () => repository.readResearchData('caller');

    await expect(read()).rejects.toThrow('authenticated request transaction');
    await expect(
      requestContextStorage.run({ userId: 'other', tenantId: null, tx }, read),
    ).rejects.toThrow('authenticated request transaction');
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([null, 'original'])(
    'scopes links to each workspace and restores %s',
    async (original) => {
      const collections = {
        projects: [{ tenant_id: 'a', id: 'project' }],
        papers: [{ tenant_id: 'b', id: 'paper' }],
        conferences: [{ tenant_id: 'b', id: 'conference' }],
        notes: [],
        tasks: [],
      };
      const base = {
        collections,
        original_tenant_id: original,
        tenant_ids: ['b', 'a'],
      };
      const settings: unknown[] = [];
      const targets: unknown[] = [];
      const execute = (query: SQL) => {
        const { sql, params } = new PgDialect().sqlToQuery(query);
        if (sql.includes('set_config')) {
          settings.push(params[0]);
          return { rows: [] };
        }
        if (!settings.length) {
          expect(sql).not.toContain('public.conference_modules');
          return { rows: [base] };
        }
        targets.push(params.filter(Array.isArray).flat());
        return {
          rows: [{ collection: 'fundings', record: { id: settings.at(-1) } }],
        };
      };
      const tx = { execute } as unknown as RequestContext['tx'];
      const result = await requestContextStorage.run(
        { userId: 'caller', tenantId: original, tx },
        () => repository.readResearchData('caller'),
      );

      expect(result.fundings).toEqual([{ id: 'a' }, { id: 'b' }]);
      expect(settings).toEqual(['b', 'a', original ?? '']);
      expect(targets).toEqual([['paper', 'paper', 'conference'], ['project']]);
    },
  );
});
