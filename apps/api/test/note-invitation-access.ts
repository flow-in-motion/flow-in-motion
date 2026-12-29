import type { Client } from 'pg';

interface Person {
  sub: string;
  email: string;
  name: string;
  id: string;
}

interface Fixture {
  tenant: string;
  owner: Person;
  data: Client;
  register(this: void, name: string): Promise<Person>;
  call(
    this: void,
    person: Person | null,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    expected: number,
    body?: Record<string, unknown>,
  ): Promise<{ id: string; acceptanceToken: string }>;
  privateLinkStatus?: number;
}

/** Share the real Nest application, migrated database and synthetic identities. */
export function registerNoteInvitationTests(fixture: () => Fixture) {
  describe('note invitations', () => {
    async function createNote(
      link: { projectId?: string; moduleId?: string } = {},
    ) {
      const { owner, call, tenant } = fixture();
      const note = await call(owner, 'post', `/tenant/${tenant}/notes`, 201, {
        title: 'Shared observation',
        visibility: 'Shared',
        content: 'First observation',
        ...link,
      });
      return note.id;
    }

    async function invite(id: string, person: Person) {
      const { owner, call, tenant } = fixture();
      const path = `/tenant/${tenant}/notes/${id}/invitations`;
      const draft = await call(owner, 'post', path, 201, {
        email: person.email,
      });
      const sent = await call(owner, 'post', `${path}/${draft.id}/send`, 201);
      return `/invitations/${sent.acceptanceToken}/accept`;
    }

    it.each(['project', 'project paper', 'standalone paper'])(
      'shares one note in a %s without granting access to its parent',
      async (kind) => {
        const { tenant, owner, call, register } = fixture();
        const invitee = await register('NoteInvitee');
        const base = `/tenant/${tenant}`;
        const project = await call(owner, 'post', `${base}/projects`, 201, {
          title: 'Closed project',
        });
        const paper =
          kind === 'project'
            ? undefined
            : await call(owner, 'post', `${base}/modules`, 201, {
                shortTitle: 'Closed paper',
                ...(kind === 'project paper' ? { projectId: project.id } : {}),
              });
        const link = paper ? { moduleId: paper.id } : { projectId: project.id };
        const id = await createNote(link);
        const other = await createNote(link);
        const mine = `/me/notes/${id}`;
        const acceptance = await invite(id, invitee);
        await call(invitee, 'get', mine, 404);
        await call(invitee, 'post', acceptance, 201);
        const opened = await call(invitee, 'get', mine, 200);
        expect(opened).toMatchObject({
          id,
          entries: [{ content: 'First observation' }],
        });
        expect(JSON.stringify(opened)).not.toMatch(
          /Closed project|Closed paper/,
        );
        expect(await call(invitee, 'get', '/me/notes', 200)).toEqual([
          expect.objectContaining({ id }),
        ]);
        await call(invitee, 'get', `/me/notes/${other}`, 404);
        await call(invitee, 'get', `/me/projects/${project.id}`, 404);
        if (paper) await call(invitee, 'get', `/me/modules/${paper.id}`, 404);
        await call(invitee, 'get', `${base}/notes`, 403);
        await call(invitee, 'post', `${mine}/entries`, 201, {
          content: 'Added observation',
        });
        await call(invitee, 'patch', mine, 200, {
          title: 'Edited note',
          visibility: 'Shared',
        });
        await call(invitee, 'patch', mine, 403, { visibility: 'Private' });
        await call(invitee, 'patch', mine, 403, {
          projectId: null,
          moduleId: null,
        });
        if (paper)
          await call(invitee, 'patch', mine, 403, { modulePinned: true });
        await call(invitee, 'delete', mine, 403);

        if (kind === 'project') {
          const parent = `${base}/projects/${project.id}`;
          await call(owner, 'post', `${parent}/archive`, 201, {
            mode: 'archive_contents',
          });
          await call(invitee, 'get', mine, 404);
          expect(await call(invitee, 'get', '/me/notes', 200)).toEqual([]);
          await call(owner, 'post', `${parent}/restore`, 201);
          await call(invitee, 'get', mine, 200);
        }

        await call(
          owner,
          'delete',
          `${base}/notes/${id}/members/${invitee.id}`,
          200,
        );
        await call(invitee, 'get', mine, 404);
        expect(await call(invitee, 'get', '/me/notes', 200)).toEqual([]);
      },
    );

    it('requires the note creator even for workspace members', async () => {
      const { tenant, owner, call, data, register } = fixture();
      const member = await register('NoteMember');
      await data.query(
        "INSERT INTO tenant_memberships (tenant_id, user_id, role, invited_at, joined_at) VALUES ($1, $2, 'member', now(), now())",
        [tenant, member.id],
      );
      const id = await createNote();
      const note = `/tenant/${tenant}/notes/${id}`;
      const roster = `${note}/members`;
      await call(member, 'post', roster, 404, { userId: member.id });
      await call(owner, 'post', roster, 201, { userId: member.id });
      await call(member, 'get', roster, 200);
      await call(member, 'post', roster, 403, { userId: member.id });
      await call(member, 'delete', `${roster}/${owner.id}`, 403);
      await call(member, 'patch', note, 403, { visibility: 'Private' });
      await call(owner, 'delete', `${roster}/${member.id}`, 200);
      await call(member, 'get', note, 404);
    });

    it('keeps withdrawn invitations closed across a private interval', async () => {
      const {
        tenant,
        owner,
        call,
        register,
        privateLinkStatus = 410,
      } = fixture();
      const invitee = await register('ExpiredNote');
      const id = await createNote();
      const acceptance = await invite(id, invitee);
      const note = `/tenant/${tenant}/notes/${id}`;
      await call(owner, 'patch', note, 200, { visibility: 'Private' });
      await call(invitee, 'post', acceptance, privateLinkStatus);
      await call(owner, 'post', `${note}/members`, 409, { userId: invitee.id });
      const own = await call(invitee, 'post', '/workspaces', 201, {
        name: 'Other workspace',
      });
      await call(
        invitee,
        'post',
        `/tenant/${own.id}/notes/${id}/members`,
        404,
        { userId: invitee.id },
      );
      await call(owner, 'patch', note, 200, { visibility: 'Shared' });
      await call(invitee, 'post', acceptance, privateLinkStatus);
      await call(invitee, 'get', `/me/notes/${id}`, 404);
    });

    it('ignores legacy private and wrong-workspace memberships', async () => {
      const { owner, tenant, call, data, register } = fixture();
      const person = await register('LegacyNote');
      const other = await call(person, 'post', '/workspaces', 201, {
        name: 'Other workspace',
      });
      const shared = await createNote();
      const hidden = await call(owner, 'post', `/tenant/${tenant}/notes`, 201, {
        title: 'Private note',
      });
      await data.query(
        'INSERT INTO note_members (tenant_id, note_id, user_id) VALUES ($1, $2, $3), ($4, $5, $3)',
        [other.id, shared, person.id, tenant, hidden.id],
      );
      await call(person, 'get', `/me/notes/${shared}`, 404);
      await call(person, 'get', `/me/notes/${hidden.id}`, 404);
      expect(await call(person, 'get', '/me/notes', 200)).toEqual([]);
      await call(owner, 'patch', `/me/notes/${hidden.id}`, 200, {
        visibility: 'Shared',
      });
      await call(person, 'get', `/me/notes/${hidden.id}`, 404);
    });
  });
}
