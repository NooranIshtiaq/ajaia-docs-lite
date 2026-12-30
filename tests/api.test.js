import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import fs from 'node:fs';
import { createApp } from '../server/app.js';
import { createTestDatabase, SEED_PASSWORD } from './database.js';

let app;
let db;

beforeEach(async () => {
  db = await createTestDatabase();
  app = createApp(db);
});

afterEach(async () => {
  await db.end();
});

/** Returns a supertest agent that keeps the session cookie for this user. */
async function signIn(name) {
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: `${name}@ajaia.test`, password: SEED_PASSWORD }).expect(200);
  return agent;
}

describe('auth', () => {
  it('rejects unauthenticated requests and wrong passwords', async () => {
    await request(app).get('/api/documents').expect(401);
    const res = await request(app).post('/api/auth/login').send({ email: 'alice@ajaia.test', password: 'nope' });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/incorrect/i);
  });

  it('logout ends the session', async () => {
    const alice = await signIn('alice');
    await alice.get('/api/auth/me').expect(200);
    await alice.post('/api/auth/logout').expect(204);
    await alice.get('/api/auth/me').expect(401);
  });
});

describe('documents', () => {
  it('creates, renames, saves and reopens a document with formatting intact', async () => {
    const alice = await signIn('alice');
    const created = await alice.post('/api/documents').send({}).expect(201);
    const { id, version } = created.body.document;
    expect(created.body.document.title).toBe('Untitled document');

    const html = '<h2>Plan</h2><p><strong>Bold</strong> <em>it</em> <u>under</u></p><ol><li><p>one</p></li></ol>';
    await alice.patch(`/api/documents/${id}`).send({ title: '  Q1   plan ', content: html, version }).expect(200);

    const reopened = await alice.get(`/api/documents/${id}`).expect(200);
    expect(reopened.body.document.title).toBe('Q1 plan');
    expect(reopened.body.document.content).toBe(html);
    expect(reopened.body.document.version).toBe(version + 1);
  });

  it('strips scripts and event handlers from saved content', async () => {
    const alice = await signIn('alice');
    const { body } = await alice.post('/api/documents').send({ title: 'x' });
    const res = await alice.patch(`/api/documents/${body.document.id}`)
      .send({ content: '<p onclick="steal()">Hi<script>alert(1)</script><img src=x onerror=alert(1)></p>' })
      .expect(200);
    expect(res.body.document.content).toBe('<p>Hi</p>');
  });

  it('validates titles', async () => {
    const alice = await signIn('alice');
    const res = await alice.post('/api/documents').send({ title: 'a'.repeat(201) }).expect(400);
    expect(res.body.error).toMatch(/200 characters/);
  });

  it('returns 409 instead of overwriting a newer version', async () => {
    const alice = await signIn('alice');
    const { body } = await alice.post('/api/documents').send({ title: 'Race' });
    const { id, version } = body.document;
    await alice.patch(`/api/documents/${id}`).send({ content: '<p>first</p>', version }).expect(200);
    const stale = await alice.patch(`/api/documents/${id}`).send({ content: '<p>second</p>', version }).expect(409);
    expect(stale.body.document.content).toBe('<p>first</p>');
  });
});

describe('sharing and access control', () => {
  async function aliceDoc() {
    const alice = await signIn('alice');
    const { body } = await alice.post('/api/documents').send({ title: 'Secret plan' });
    return { alice, id: body.document.id };
  }

  it('hides a document from users it is not shared with', async () => {
    const { id } = await aliceDoc();
    const bob = await signIn('bob');
    await bob.get(`/api/documents/${id}`).expect(404);
    await bob.patch(`/api/documents/${id}`).send({ title: 'pwned' }).expect(404);
    const list = await bob.get('/api/documents');
    expect(list.body.shared.map((d) => d.title)).not.toContain('Secret plan');
  });

  it('lets an editor edit and lists the doc under "shared with me"', async () => {
    const { alice, id } = await aliceDoc();
    await alice.post(`/api/documents/${id}/shares`).send({ email: 'bob@ajaia.test', role: 'editor' }).expect(201);

    const bob = await signIn('bob');
    const list = await bob.get('/api/documents');
    const shared = list.body.shared.find((d) => d.id === id);
    expect(shared).toMatchObject({ role: 'editor', owner: { name: 'Alice' } });
    expect(list.body.owned.find((d) => d.id === id)).toBeUndefined();

    await bob.patch(`/api/documents/${id}`).send({ content: '<p>Bob was here</p>' }).expect(200);
    const doc = await alice.get(`/api/documents/${id}`);
    expect(doc.body.document.content).toBe('<p>Bob was here</p>');
  });

  it('gives viewers read-only access and keeps sharing owner-only', async () => {
    const { alice, id } = await aliceDoc();
    await alice.post(`/api/documents/${id}/shares`).send({ email: 'carol@ajaia.test', role: 'viewer' }).expect(201);

    const carol = await signIn('carol');
    const doc = await carol.get(`/api/documents/${id}`).expect(200);
    expect(doc.body.document.role).toBe('viewer');
    expect(doc.body.document.shares).toBeUndefined(); // share list is owner-only
    await carol.patch(`/api/documents/${id}`).send({ content: '<p>edit</p>' }).expect(403);
    await carol.post(`/api/documents/${id}/shares`).send({ email: 'bob@ajaia.test' }).expect(403);
    await carol.delete(`/api/documents/${id}`).expect(403);
  });

  it('revoking a share removes access', async () => {
    const { alice, id } = await aliceDoc();
    const shared = await alice.post(`/api/documents/${id}/shares`).send({ email: 'bob@ajaia.test', role: 'editor' });
    const bobId = shared.body.shares[0].userId;
    const bob = await signIn('bob');
    await bob.get(`/api/documents/${id}`).expect(200);

    await alice.delete(`/api/documents/${id}/shares/${bobId}`).expect(200);
    await bob.get(`/api/documents/${id}`).expect(404);
  });

  it('rejects unknown users, self-shares and bad roles', async () => {
    const { alice, id } = await aliceDoc();
    await alice.post(`/api/documents/${id}/shares`).send({ email: 'nobody@ajaia.test' }).expect(404);
    await alice.post(`/api/documents/${id}/shares`).send({ email: 'alice@ajaia.test' }).expect(400);
    await alice.post(`/api/documents/${id}/shares`).send({ email: 'bob@ajaia.test', role: 'admin' }).expect(400);
  });

  it('lets a viewer request edit access and lets the owner approve it', async () => {
    const { alice, id } = await aliceDoc();
    await alice.post(`/api/documents/${id}/shares`).send({ email: 'bob@ajaia.test', role: 'viewer' }).expect(201);

    const bob = await signIn('bob');
    const requested = await bob.post(`/api/documents/${id}/access-request`).expect(201);
    expect(requested.body.accessRequest.status).toBe('pending');

    const duplicate = await bob.post(`/api/documents/${id}/access-request`).expect(200);
    expect(duplicate.body.accessRequest.status).toBe('pending');

    const pending = await alice.get(`/api/documents/${id}/access-requests`).expect(200);
    expect(pending.body.requests).toHaveLength(1);

    await alice.patch(`/api/documents/${id}/access-requests/${pending.body.requests[0].id}`)
      .send({ action: 'approve' }).expect(200);

    await bob.patch(`/api/documents/${id}`)
      .send({ content: '<p>Approved edit</p>' }).expect(200);
  });

  it('lets the owner deny edit access and hides edit capability', async () => {
    const { alice, id } = await aliceDoc();
    await alice.post(`/api/documents/${id}/shares`).send({ email: 'bob@ajaia.test', role: 'viewer' }).expect(201);

    const bob = await signIn('bob');
    await bob.post(`/api/documents/${id}/access-request`).expect(201);
    const pending = await alice.get(`/api/documents/${id}/access-requests`).expect(200);

    await alice.patch(`/api/documents/${id}/access-requests/${pending.body.requests[0].id}`)
      .send({ action: 'deny' }).expect(200);

    const deniedDoc = await bob.get(`/api/documents/${id}`).expect(200);
    expect(deniedDoc.body.document.accessRequest.status).toBe('denied');
    await bob.patch(`/api/documents/${id}`)
      .send({ content: '<p>Should not save</p>' }).expect(403);
  });

  it('shows active collaborators only to users with document access', async () => {
    const { alice, id } = await aliceDoc();
    await alice.post(`/api/documents/${id}/shares`).send({ email: 'bob@ajaia.test', role: 'viewer' }).expect(201);
    const bob = await signIn('bob');
    const stranger = await signIn('carol');

    const alicePresence = await alice.post(`/api/documents/${id}/presence`).expect(200);
    expect(alicePresence.body.users).toHaveLength(1);
    expect(alicePresence.body.users[0]).toMatchObject({ name: 'Alice', isCurrentUser: 1 });

    const bobPresence = await bob.post(`/api/documents/${id}/presence`).expect(200);
    expect(bobPresence.body.users.map((user) => user.name)).toEqual(['Bob', 'Alice']);
    await stranger.post(`/api/documents/${id}/presence`).expect(404);
    await request(app).post(`/api/documents/${id}/presence`).expect(401);
  });
});

describe('file import', () => {
  it('turns a Markdown file into a new formatted document', async () => {
    const alice = await signIn('alice');
    const md = '# Meeting notes\n\nWe agreed on **three** things:\n\n- ship\n- test\n- *rest*\n';
    const res = await alice.post('/api/documents/import')
      .attach('file', Buffer.from(md), 'notes.md').expect(201);
    expect(res.body.document.title).toBe('notes');
    expect(res.body.document.content).toContain('<h1>Meeting notes</h1>');
    expect(res.body.document.content).toContain('<strong>three</strong>');
    expect(res.body.document.content).toContain('<li><em>rest</em></li>');
  });

  it('converts a Word .docx file, keeping headings and inline formatting', async () => {
    const alice = await signIn('alice');
    const docx = fs.readFileSync(new URL('../samples/quarterly-review.docx', import.meta.url));
    const res = await alice.post('/api/documents/import').attach('file', docx, 'quarterly-review.docx').expect(201);
    const html = res.body.document.content;
    expect(html).toContain('<h1>Quarterly Review</h1>');
    expect(html).toContain('<strong>12%</strong>');
    expect(html).toContain('<em>flat</em>');
    expect(html).toContain('<u>Next steps</u>');
  });

  it('escapes HTML in plain-text files and keeps paragraphs', async () => {
    const alice = await signIn('alice');
    const res = await alice.post('/api/documents/import')
      .attach('file', Buffer.from('Hello <b>world</b>\n\nSecond para'), 'hello.txt').expect(201);
    expect(res.body.document.content).toBe('<p>Hello &lt;b&gt;world&lt;/b&gt;</p><p>Second para</p>');
  });

  it('rejects unsupported, empty and missing files', async () => {
    const alice = await signIn('alice');
    const pdf = await alice.post('/api/documents/import').attach('file', Buffer.from('%PDF'), 'x.pdf').expect(400);
    expect(pdf.body.error).toMatch(/\.txt, \.md, \.docx/);
    await alice.post('/api/documents/import').attach('file', Buffer.from('   \n\n'), 'blank.txt').expect(400);
    await alice.post('/api/documents/import').expect(400);
  });
});
