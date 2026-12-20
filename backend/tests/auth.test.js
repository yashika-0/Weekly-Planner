import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { setup, teardown, newUser, testEnv } from './helpers.js';

let c;
before(async () => { c = await setup(); });
after(teardown);

test('register returns a token and hides the password hash', async () => {
  const res = await c.http.post('/api/auth/register').send({ email: 'A@Example.com', password: 'password123' });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.user.email, 'a@example.com');
  assert.ok(res.body.data.token);
  assert.equal(JSON.stringify(res.body).includes('password_hash'), false);
  assert.equal(typeof res.body.data.user.id, 'string');
});

test('duplicate email -> 409', async () => {
  await c.http.post('/api/auth/register').send({ email: 'dup@example.com', password: 'password123' });
  const res = await c.http.post('/api/auth/register').send({ email: 'DUP@example.com', password: 'password123' });
  assert.equal(res.status, 409);
});

test('validation: bad email and short password -> 400', async () => {
  assert.equal((await c.http.post('/api/auth/register').send({ email: 'nope', password: 'password123' })).status, 400);
  assert.equal((await c.http.post('/api/auth/register').send({ email: 'x@example.com', password: 'short' })).status, 400);
});

test('passwords are stored hashed with bcrypt', async () => {
  await c.http.post('/api/auth/register').send({ email: 'h@example.com', password: 'password123' });
  const [rows] = await c.pool.query('SELECT password_hash FROM users WHERE email = ?', ['h@example.com']);
  assert.match(rows[0].password_hash, /^\$2[aby]\$/);
  assert.notEqual(rows[0].password_hash, 'password123');
});

test('login: success, wrong password and unknown email give the same generic 401', async () => {
  await c.http.post('/api/auth/register').send({ email: 'l@example.com', password: 'password123' });
  const ok = await c.http.post('/api/auth/login').send({ email: 'l@example.com', password: 'password123' });
  assert.equal(ok.status, 200);
  const bad = await c.http.post('/api/auth/login').send({ email: 'l@example.com', password: 'wrongpass1' });
  const unknown = await c.http.post('/api/auth/login').send({ email: 'ghost@example.com', password: 'password123' });
  assert.equal(bad.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(bad.body, unknown.body);
});

test('me requires a valid token', async () => {
  assert.equal((await c.http.get('/api/auth/me')).status, 401);
  assert.equal((await c.http.get('/api/auth/me').set('Authorization', 'Bearer garbage')).status, 401);
  const u = await newUser(c.http);
  const res = await c.http.get('/api/auth/me').set(u.auth);
  assert.equal(res.status, 200);
  assert.equal(res.body.data.user.email, u.email);
});

test('tokens with the wrong secret, alg none or expired are rejected', async () => {
  const u = await newUser(c.http);
  const forged = jwt.sign({ sub: u.id }, 'x'.repeat(40));
  assert.equal((await c.http.get('/api/auth/me').set('Authorization', `Bearer ${forged}`)).status, 401);
  const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: u.id })).toString('base64url')}.`;
  assert.equal((await c.http.get('/api/auth/me').set('Authorization', `Bearer ${none}`)).status, 401);
  const expired = jwt.sign({ sub: u.id }, testEnv.JWT_SECRET, { expiresIn: -10 });
  assert.equal((await c.http.get('/api/auth/me').set('Authorization', `Bearer ${expired}`)).status, 401);
});

test('token for a deleted user is rejected', async () => {
  const u = await newUser(c.http);
  await c.pool.query('DELETE FROM users WHERE id = ?', [u.id]);
  assert.equal((await c.http.get('/api/auth/me').set(u.auth)).status, 401);
});

test('health works without auth; unknown route is JSON 404; CORS allow-list', async () => {
  assert.equal((await c.http.get('/api/health')).status, 200);
  assert.equal((await c.http.get('/api/nope')).status, 401); // unknown API routes need a token too
  const u = await newUser(c.http);
  const nf = await c.http.get('/api/nope').set(u.auth);
  assert.equal(nf.status, 404);
  assert.equal(nf.body.error.code, 'NOT_FOUND');
  const ok = await c.http.get('/api/health').set('Origin', 'http://localhost:5173');
  assert.equal(ok.headers['access-control-allow-origin'], 'http://localhost:5173');
  const bad = await c.http.get('/api/health').set('Origin', 'https://evil.example');
  assert.equal(bad.status, 403);
});
