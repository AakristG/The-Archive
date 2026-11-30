// Run with:  node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildModel, tablesTouched } from '../src/data.js';
import { parseQuery, QueryError } from '../src/query.js';

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const model = buildModel(load('../data/schema.json'), load('../data/querylog.json'));
const route = (sql) => parseQuery(sql, model).stops.map((s) => s.table);

test('single-table SELECT is one stop', () => {
  assert.deepEqual(route("SELECT * FROM customers WHERE email = 'a@b.c'"), ['customers']);
});

test('JOIN produces ordered stops and follows the declared FK', () => {
  const q = parseQuery('SELECT * FROM customers c JOIN orders o ON o.customer_id = c.customer_id', model);
  assert.deepEqual(q.stops.map((s) => s.table), ['customers', 'orders']);
  assert.equal(q.stops[1].edge.from, 'orders');
  assert.equal(q.stops[1].edge.fromColumn, 'customer_id');
  assert.equal(q.stops[1].fromTable, 'customers');
});

test('every preset parses with a cable for every JOIN', () => {
  for (const p of model.presets) {
    const q = parseQuery(p.sql, model);
    q.stops.slice(1).forEach((s) => assert.ok(s.edge, `${p.label}: ${s.table} has no FK edge`));
    assert.equal(q.warnings.length, 0, p.label);
  }
});

test('LEFT OUTER JOIN, USING and no-alias forms', () => {
  assert.deepEqual(route('select * from orders o left outer join customers on customers.customer_id=o.customer_id'), ['orders', 'customers']);
  const q = parseQuery('SELECT * FROM orders JOIN payments USING (order_id)', model);
  assert.equal(q.stops[1].edge.from, 'payments');
});

test('non-FK join still plays but warns', () => {
  const q = parseQuery('SELECT * FROM orders o JOIN products p ON p.price = o.total', model);
  assert.equal(q.stops[1].edge, null);
  assert.equal(q.warnings.length, 1);
});

test('helpful errors for unsupported input', () => {
  assert.throws(() => parseQuery('UPDATE orders SET status = 1', model), QueryError);
  assert.throws(() => parseQuery('SELECT * FROM nope', model), /Unknown table "nope"/);
  assert.throws(() => parseQuery('SELECT * FROM orders, customers', model), /Comma-style/);
  assert.throws(() => parseQuery('SELECT * FROM orders WHERE id IN (SELECT 1)', model), /Subqueries/);
  assert.throws(() => parseQuery('WITH t AS (SELECT 1) SELECT * FROM customers', model), /CTEs/);
  assert.throws(() => parseQuery('SELECT * FROM customers UNION SELECT * FROM orders', model), /Set operations/);
});

test('bracketed identifiers and USING match declared FKs accurately', () => {
  const q = parseQuery('SELECT * FROM [customers] c JOIN [orders] o ON [o].[customer_id] = [c].[customer_id]', model);
  assert.equal(q.stops[1].edge.from, 'orders');
  const u = parseQuery('SELECT * FROM orders JOIN shipments USING (order_id)', model);
  assert.equal(u.stops[1].edge.from, 'shipments');
  assert.equal(u.stops[1].edge.fromColumn, 'order_id');
});

test('keywords inside strings and comments are ignored', () => {
  assert.deepEqual(route("SELECT 'join products' AS x FROM customers -- JOIN orders\nWHERE 1=1"), ['customers']);
});

test('query log drives frequency (products is hottest in the sample)', () => {
  const hottest = [...model.tables].sort((a, b) => b.freq - a.freq)[0];
  assert.equal(hottest.name, 'products');
  assert.equal(hottest.freq, 1);
  assert.deepEqual(tablesTouched('INSERT INTO orders VALUES (1)').sort(), ['orders']);
});
