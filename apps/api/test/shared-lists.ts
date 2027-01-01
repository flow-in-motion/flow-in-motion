import type { Client } from 'pg';

interface Person {
  sub: string;
  email: string;
  name: string;
  id: string;
}
interface Row {
  id: string;
  title: string;
  tenantId: string;
  paperCount?: number;
  noteCount?: number;
}
interface Fixture {
  tenant: string;
  owner: Person;
  data: Client;
  register(this: void, name: string): Promise<Person>;
  call(
    this: void,
    person: Person | null,
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    expected: number,
    body?: Record<string, unknown>,
  ): Promise<any>;
}

/** List pages on the real API, migrated schema and row-level security. */
export function registerSharedListTests(fixture: () => Fixture) {
  const { call } = {
    call: (...args: Parameters<Fixture['call']>) => fixture().call(...args),
  };
  const list = async (person: Person, path: string, query = '') =>
    (await call(person, 'get', `${path}?${query}`, 200)) as {
      data: Row[];
      meta: { totalItems: number };
    };
  const workspaceFor = async (person: Person, name: string) =>
    ((await call(person, 'post', '/workspaces', 201, { name })) as Row).id;

  describe('shared items in the recipient’s own lists', () => {
    it.each([
      ['projects', 'collaborators', { title: 'Shared item' }, 'sortBy=due&'],
      ['modules', 'collaborators', { shortTitle: 'Shared item' }, ''],
      ['tasks', 'members', { title: 'Shared item', visibility: 'Shared' }, ''],
      ['notes', 'members', { title: 'Shared item', visibility: 'Shared' }, ''],
    ])(
      'lists an accepted %s invitation until access is removed',
      async (resource, roster, values, sort) => {
        const { tenant, owner, register } = fixture();
        const recipient = await register('ListRecipient');
        const bystander = await register('ListBystander');
        const own = `/tenant/${await workspaceFor(recipient, 'Recipient')}/${resource}`;
        const other = `/tenant/${await workspaceFor(bystander, 'Bystander')}/${resource}`;
        const shared = `${sort}includeShared=true&pageSize=100`;

        // The parent and a sibling stay private throughout.
        const parent = (await call(
          owner,
          'post',
          `/tenant/${tenant}/projects`,
          201,
          {
            title: 'Hidden parent project',
          },
        )) as Row;
        const link = resource === 'projects' ? {} : { projectId: parent.id };
        const base = `/tenant/${tenant}/${resource}`;
        const item = (await call(owner, 'post', base, 201, {
          ...values,
          ...link,
        })) as Row;
        const sibling = (await call(owner, 'post', base, 201, {
          ...values,
          ...link,
        })) as Row;
        const ids = async (person: Person, path: string, query: string) =>
          (await list(person, path, query)).data.map((row) => row.id);

        const draft = await call(
          owner,
          'post',
          `${base}/${item.id}/invitations`,
          201,
          {
            email: recipient.email,
          },
        );
        const sent = await call(
          owner,
          'post',
          `${base}/${item.id}/invitations/${draft.id}/send`,
          201,
        );
        expect(await ids(recipient, own, shared)).not.toContain(item.id);

        await call(
          recipient,
          'post',
          `/invitations/${sent.acceptanceToken}/accept`,
          201,
        );
        const before = await list(recipient, own, sort);
        const after = await list(recipient, own, shared);
        expect(before.data.map((row) => row.id)).not.toContain(item.id);
        expect(after.data.map((row) => row.id)).toContain(item.id);
        expect(after.data.map((row) => row.id)).not.toContain(sibling.id);
        expect(after.meta.totalItems).toBe(before.meta.totalItems + 1);
        expect(JSON.stringify(after)).not.toContain('Hidden parent project');
        if (resource === 'modules') {
          // The paper is with its owner, so it is not the recipient's "Me".
          expect(
            await ids(recipient, own, `${shared}&currentlyWithTypes=me`),
          ).not.toContain(item.id);
        }
        if (resource === 'notes') {
          // The owner's pin leaves the recipient's own order alone.
          await call(owner, 'patch', `${base}/${item.id}`, 200, {
            pinned: true,
          });
          const mine = (await call(recipient, 'post', own, 201, {
            title: 'Newer note',
          })) as Row;
          expect(await ids(recipient, own, shared)).toEqual([mine.id, item.id]);
          await call(recipient, 'patch', `${own}/${mine.id}`, 200, {
            pinned: true,
          });
        }
        expect(
          (await list(recipient, own, `${shared}&search=Hidden%20parent`)).data,
        ).toEqual([]);
        expect(await ids(bystander, other, shared)).not.toContain(item.id);
        // Sharing one item opens nothing else in the owner's workspace.
        await call(recipient, 'get', base, 403);

        await call(
          owner,
          'delete',
          `${base}/${item.id}/${roster}/${recipient.id}`,
          200,
        );
        expect(await ids(recipient, own, shared)).not.toContain(item.id);
      },
    );

    it('drops a shared item while it is archived or private again', async () => {
      const { tenant, owner, register, data } = fixture();
      const recipient = await register('ArchiveRecipient');
      const own = `/tenant/${await workspaceFor(recipient, 'Recipient')}`;
      const accept = async (path: string) => {
        const draft = await call(owner, 'post', `${path}/invitations`, 201, {
          email: recipient.email,
        });
        const sent = await call(
          owner,
          'post',
          `${path}/invitations/${draft.id}/send`,
          201,
        );
        await call(
          recipient,
          'post',
          `/invitations/${sent.acceptanceToken}/accept`,
          201,
        );
      };
      const project = (await call(
        owner,
        'post',
        `/tenant/${tenant}/projects`,
        201,
        {
          title: 'Soon archived',
        },
      )) as Row;
      const note = (await call(owner, 'post', `/tenant/${tenant}/notes`, 201, {
        title: 'Soon private',
        visibility: 'Shared',
      })) as Row;
      await accept(`/tenant/${tenant}/projects/${project.id}`);
      await accept(`/tenant/${tenant}/notes/${note.id}`);
      const titles = async () =>
        [
          ...(
            await list(
              recipient,
              `${own}/projects`,
              'sortBy=due&includeShared=true',
            )
          ).data,
          ...(await list(recipient, `${own}/notes`, 'includeShared=true')).data,
        ].map((row) => row.title);
      expect(await titles()).toEqual(
        expect.arrayContaining(['Soon archived', 'Soon private']),
      );

      await data.query(
        'UPDATE projects SET archived_at = now() WHERE id = $1',
        [project.id],
      );
      await call(owner, 'patch', `/tenant/${tenant}/notes/${note.id}`, 200, {
        visibility: 'Private',
      });
      const remaining = await titles();
      expect(remaining).not.toContain('Soon archived');
      expect(remaining).not.toContain('Soon private');
    });
  });

  describe('a shared paper from a workspace with its own stages', () => {
    it('shows the recipient the real stage and progress, read-only', async () => {
      const { register, data } = fixture();
      const author = await register('StageAuthor');
      const reader = await register('StageReader');
      const stranger = await register('StageStranger');
      const tenant = await workspaceFor(author, 'Custom stages');
      const own = `/tenant/${await workspaceFor(reader, 'Reader')}`;
      const base = `/tenant/${tenant}`;

      // Two stages hidden, so 13 are shown, and Drafting moved to fourth.
      const stages = `${base}/module-pipeline-stages`;
      const order = (
        (await call(author, 'get', stages, 200)) as { value: string }[]
      ).map((stage) => stage.value);
      const moved = order.filter((value) => value !== 'Drafting & Writing');
      moved.splice(3, 0, 'Drafting & Writing');
      await call(author, 'put', `${stages}/order`, 200, { order: moved });
      for (const value of ['Dissemination', 'Complete']) {
        await call(author, 'patch', `${stages}/visibility`, 200, {
          value,
          hidden: true,
        });
      }

      const share = async (stage?: string) => {
        const paper = (await call(author, 'post', `${base}/modules`, 201, {
          shortTitle: stage ?? 'No stage',
          ...(stage ? { pipelineStage: stage } : {}),
        })) as Row;
        const path = `${base}/modules/${paper.id}/invitations`;
        const draft = await call(author, 'post', path, 201, {
          email: reader.email,
        });
        const sent = await call(
          author,
          'post',
          `${path}/${draft.id}/send`,
          201,
        );
        await call(
          reader,
          'post',
          `/invitations/${sent.acceptanceToken}/accept`,
          201,
        );
        return paper.id;
      };
      const drafting = await share('Drafting & Writing');
      const submitted = await share('Submitted, Under Review');
      const hidden = await share('Complete');
      await call(reader, 'post', `${own}/modules`, 201, {
        shortTitle: 'Own paper',
        pipelineStage: 'Drafting & Writing',
      });

      const papers = async (query = '') =>
        (await call(
          reader,
          'get',
          `${own}/modules?includeShared=true&${query}`,
          200,
        )) as {
          data: {
            id: string;
            shortTitle: string;
            pipelineStage: string;
            stageProgress: number;
          }[];
          summary: { review: number };
        };
      const all = await papers('sortBy=progress&sortDirection=desc');
      expect(
        all.data.map((paper) => [
          paper.shortTitle,
          paper.pipelineStage,
          paper.stageProgress,
        ]),
      ).toEqual([
        ['Submitted, Under Review', 'Submitted, Under Review', 85],
        ['Own paper', 'Drafting & Writing', 67],
        ['Drafting & Writing', 'Drafting & Writing', 31],
        ['Complete', 'Complete', 0],
      ]);
      expect(all.summary.review).toBe(1);
      expect(
        (await papers('stages=Submitted%2C%20Under%20Review')).data.map(
          (paper) => paper.id,
        ),
      ).toEqual([submitted]);
      expect(
        (await papers('stages=Unassigned')).data.map((paper) => paper.id),
      ).toEqual([hidden]);
      expect(
        await call(reader, 'get', `/me/modules/${drafting}`, 200),
      ).toMatchObject({ pipelineStage: 'Drafting & Writing' });
      await call(reader, 'get', stages, 403);

      // The runtime role itself can read the rows, and only read them.
      const as = async (person: Person, sql: string) => {
        await data.query('BEGIN');
        try {
          await data.query('SET LOCAL ROLE research_tracker_app');
          await data.query(
            "SELECT set_config('app.current_user_id', $1, true)",
            [person.id],
          );
          return (await data.query(sql, [tenant])).rowCount;
        } finally {
          await data.query('ROLLBACK');
        }
      };
      const where = `"enum" WHERE tenant_id = $1`;
      const rename = `UPDATE "enum" SET hidden = true WHERE tenant_id = $1`;
      expect(await as(reader, `SELECT id FROM ${where}`)).toBe(15);
      expect(await as(reader, rename)).toBe(0);
      expect(await as(reader, `DELETE FROM ${where}`)).toBe(0);
      expect(await as(stranger, `SELECT id FROM ${where}`)).toBe(0);
      expect(await as(author, rename)).toBe(15);

      for (const paper of [drafting, submitted, hidden]) {
        await call(
          author,
          'delete',
          `${base}/modules/${paper}/collaborators/${reader.id}`,
          200,
        );
      }
      expect(await as(reader, `SELECT id FROM ${where}`)).toBe(0);

      const reset = (await call(author, 'post', `${stages}/reset`, 201)) as {
        value: string;
        hidden: boolean;
      }[];
      expect(reset.map((stage) => stage.value)).toEqual(order);
      expect(reset.some((stage) => stage.hidden)).toBe(false);
    });
  });

  describe('the Projects list', () => {
    it('counts, searches, filters and sorts every project before paging', async () => {
      const { register, data } = fixture();
      const person = await register('ManyProjects');
      const workspace = await workspaceFor(person, 'Many projects');
      const base = `/tenant/${workspace}`;
      const { rows } = await data.query<{ id: string }>(
        `WITH added AS (
           INSERT INTO projects (tenant_id, user_id, title, due_date, status_id)
           SELECT $1, $2, 'Study ' || lpad(n::text, 2, '0'),
             CASE WHEN n > 1 THEN date '2027-01-01' + n END,
             (SELECT id FROM "enum" WHERE category = 'project_status'
               AND value = CASE WHEN n % 2 = 0 THEN 'Active' ELSE 'Parked' END LIMIT 1)
           FROM generate_series(1, 45) n RETURNING id, title)
         INSERT INTO project_collaborators (tenant_id, project_id, user_id, role_id)
         SELECT $1, added.id, $2, (SELECT id FROM "enum" WHERE category = 'project_role' AND value = 'Owner' LIMIT 1)
         FROM added ORDER BY added.title RETURNING project_id AS id`,
        [workspace, person.id],
      );
      const busiest = rows[44]!.id;
      const paper = (await call(person, 'post', `${base}/modules`, 201, {
        shortTitle: 'First paper',
        projectId: busiest,
      })) as Row;
      for (let n = 0; n < 24; n++) {
        await call(person, 'post', `${base}/modules`, 201, {
          shortTitle: `Paper ${n}`,
          projectId: busiest,
        });
        await call(person, 'post', `${base}/notes`, 201, {
          title: `Note ${n}`,
          projectId: busiest,
        });
      }
      await call(person, 'post', `${base}/notes`, 201, {
        title: 'On a paper',
        moduleId: paper.id,
      });
      const page = (query: string) => list(person, `${base}/projects`, query);

      // More than the 20 rows the page used to count from.
      const byPapers = await page('sortBy=papers&sortDirection=desc');
      expect(byPapers.data).toHaveLength(20);
      expect(byPapers.data[0]).toMatchObject({
        id: busiest,
        paperCount: 25,
        noteCount: 25,
      });
      expect((await page('sortBy=notes&sortDirection=desc')).data[0]!.id).toBe(
        busiest,
      );

      const all = [1, 2, 3].map((n) => page(`sortBy=project&page=${n}`));
      const titles = (await Promise.all(all)).flatMap(({ data: d }) =>
        d.map((row) => row.title),
      );
      expect(titles).toEqual([...titles].sort());
      expect(new Set(titles).size).toBe(46);
      expect(titles).toContain('General');

      expect(
        (await page('sortBy=project&search=study%2044')).data.map(
          (r) => r.title,
        ),
      ).toEqual(['Study 44']);
      expect(
        (await page('sortBy=due&statuses=Parked&pageSize=5')).meta.totalItems,
      ).toBe(23);
      expect(
        (await page('sortBy=due&statuses=Active&statuses=Parked')).meta
          .totalItems,
      ).toBe(45);
      expect(
        (await page('sortBy=due&roles=Owner&pageSize=5')).meta.totalItems,
      ).toBe(46);
      expect((await page('sortBy=due&roles=Supervisor')).data).toEqual([]);
      for (const direction of ['asc', 'desc']) {
        const last = await page(
          `sortBy=due&sortDirection=${direction}&pageSize=all`,
        );
        expect(
          last.data
            .slice(-2)
            .map((row) => row.title)
            .sort(),
        ).toEqual(['General', 'Study 01']);
      }
      expect((await page('sortBy=status&pageSize=1')).data[0]).toMatchObject({
        status: 'Active',
      });
      await call(person, 'get', `${base}/projects?sortBy=createdAt`, 400);
    });
  });
}
