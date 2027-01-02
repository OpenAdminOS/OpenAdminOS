import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RunLlmApi } from '@openadminos/agent-sdk';
import { createGraphAdapter, createQueuedRun, executeRun, findRegistryAgentById, toInstalledAgent } from './index.js';

async function report(slug: string, records: unknown[]) {
  const listing = findRegistryAgentById(slug);
  assert.ok(listing);
  const agent = toInstalledAgent(listing, new Date());
  let prompt = '';
  const llm: RunLlmApi = {
    available: true,
    async complete() { throw new Error('Agent runs use the streaming boundary.'); },
    async *stream(input) {
      prompt = input.prompt;
      yield { delta: 'Reviewed.', accumulated: 'Reviewed.', model: 'test', done: true };
    },
  };
  const completed = await executeRun({
    run: createQueuedRun({ agent, providerId: 'ollama' }), agent, providerId: 'ollama', llm,
    createGraph: () => createGraphAdapter({
      tokenProvider: async () => 'test',
      fetchImpl: async () => Response.json({ value: records }),
    }),
    onProgress() {},
  });
  assert.equal(completed.status, 'completed', completed.error);
  assert.equal((completed.result as { total: number }).total, records.length);
  return { prompt, data: completed.result };
}

for (const slug of ['dormant-app-registrations', 'tenant-change-audit']) {
  test(`${slug} preserves full counts while limiting oversized report evidence`, async () => {
    const records = Array.from({ length: 120 }, (_, i) => ({
      id: String(i), displayName: `App ${i}`, createdDateTime: '2020-01-01T00:00:00Z',
      activityDateTime: '2026-09-15T00:00:00Z', activityDisplayName: 'Update application',
      signInAudience: 'AzureADMyOrg', publisherDomain: 'example.test', category: 'ApplicationManagement', result: 'success',
      notes: i === 0 ? 'x'.repeat(100_000) : 'Review ownership',
      targetResources: i === 0 ? [{ modifiedProperties: [{ newValue: 'y'.repeat(100_000) }] }] : [],
    }));
    const { prompt } = await report(slug, records);
    assert.ok(prompt.length < 10_000, `Prompt has ${prompt.length} characters`);
    assert.match(prompt, /"coverage":"partial/);
    assert.match(prompt, /"omittedRecords":[1-9]/);
    assert.doesNotMatch(prompt, /x{1000}|y{1000}/);
    if (slug === 'dormant-app-registrations') assert.match(prompt, /1095\+ days — 120/);
  });
}

test('dormant app creation ages are exclusive in the model prompt and the returned records', async () => {
  const now = Date.now();
  const apps = [89, 90, 364, 365, 730, 1094, 1095].map(days => ({
    id: String(days), createdDateTime: new Date(now - days * 86_400_000).toISOString(),
  }));
  const { prompt, data } = await report('dormant-app-registrations', [
    ...apps, { id: 'missing' }, { id: 'invalid', createdDateTime: 'unknown' },
  ]);
  assert.match(prompt, /mutually exclusive/);
  assert.match(prompt, /under 90 days old and those with missing or invalid creation dates/);
  assert.match(prompt, /1095\+ days — 1\n365–1094 days — 3\n90–364 days — 2\n/);
  assert.deepEqual((data as { byCreatedAge: unknown }).byCreatedAge, {
    '1095+ days': apps.slice(6),
    '365–1094 days': apps.slice(3, 6),
    '90–364 days': apps.slice(1, 3),
  });
});
