import { test } from 'node:test';
test('bounded actor deployment operation model', async () => { await import('../models/actor-deployment-operation-v1.mjs'); });

test('bounded actor deployment routing model', async () => { await import('../models/actor-deployment-routing-v1.mjs'); });

test('bounded deployment receipt eviction and namespace fencing', async () => { await import('../models/actor-deployment-receipt-fence-v1.mjs'); });

test('bounded actor deployment asynchronous eligibility and pinning model', async () => { await import('../models/actor-deployment-health-v1.mjs'); });
