// Node-level coverage for the issue #2 tenant-isolation classification
// rules, so they run in CI instead of only inside the deployed
// legacyPortalMigrationTests Base44 function. Synthetic fixtures only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyCustomerOwnership, classifyRelatedOwnership } from "../base44/shared/legacyPortalMigration.ts";

const shopA = "shop-a@example.test";
const shopB = "shop-b@example.test";
const tenants = new Set([shopA, shopB]);

test("legacy creator deterministically scopes a missing customer tenant", () => {
  const result = classifyCustomerOwnership({ id: "c1", created_by: shopA }, tenants);
  assert.equal(result.status, "backfill");
  assert.equal(result.tenant, shopA);
});

test("explicit tenant that disagrees with creator is ambiguous, never guessed", () => {
  const result = classifyCustomerOwnership({ id: "c2", shop_owner_email: shopA, created_by: shopB }, tenants);
  assert.equal(result.status, "ambiguous");
});

test("customer with no reliable tenant stays unscoped", () => {
  const result = classifyCustomerOwnership({ id: "c3" }, tenants);
  assert.equal(result.status, "unscoped");
});

test("unregistered explicit tenant stays unscoped", () => {
  const result = classifyCustomerOwnership({ id: "c4", shop_owner_email: "stranger@example.test" }, tenants);
  assert.equal(result.status, "unscoped");
  assert.equal(result.reason, "explicit_tenant_not_registered");
});

test("active Center Control resolution wins when it names a valid tenant", () => {
  const result = classifyCustomerOwnership(
    { id: "c5", shop_owner_email: shopA, created_by: shopB },
    tenants,
    { active: true, resolved_tenant: shopB },
  );
  assert.equal(result.status, "safe");
  assert.equal(result.tenant, shopB);
});

function contextWith(vehicle) {
  return {
    Customer: new Map([["c1", { id: "c1", created_by: shopA }]]),
    Vehicle: new Map([[vehicle.id, vehicle]]),
    RepairOrder: new Map(),
    Estimate: new Map(),
    Invoice: new Map(),
  };
}
const ownership = new Map([["c1", { status: "backfill", tenant: shopA }]]);

test("related record missing tenant backfills only through its customer", () => {
  const vehicle = { id: "v1", customer_id: "c1" };
  const result = classifyRelatedOwnership("Vehicle", vehicle, contextWith(vehicle), ownership);
  assert.equal(result.status, "backfill");
  assert.equal(result.tenant, shopA);
  assert.equal(result.tenantField, "shop_owner_email");
});

test("related record stamped for another shop is a conflict", () => {
  const vehicle = { id: "v2", customer_id: "c1", shop_owner_email: shopB };
  const result = classifyRelatedOwnership("Vehicle", vehicle, contextWith(vehicle), ownership);
  assert.equal(result.status, "conflict");
});

test("related record with no customer relationship is an orphan", () => {
  const vehicle = { id: "v3" };
  const result = classifyRelatedOwnership("Vehicle", vehicle, contextWith(vehicle), ownership);
  assert.equal(result.status, "orphan");
});
