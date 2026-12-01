import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { createSecureContext } from "node:tls";
import { test } from "node:test";
import { databaseTlsOptions } from "../src/lib/workspace/database-tls.ts";

test("Supabase direct and pooler connections trust the published CA, not arbitrary certificates", () => {
  for (const hostname of ["db.abc123.supabase.co", "aws-0-ap-south-1.pooler.supabase.com"]) {
    const options = databaseTlsOptions(`postgres://user:pass@${hostname}:5432/postgres?sslmode=require`, "");
    assert.equal(options.rejectUnauthorized, true);
    const cert = new X509Certificate(options.ca);
    assert.equal(cert.ca, true);
    assert.equal(cert.fingerprint256, "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA");
    assert.ok(cert.verify(cert.publicKey));
    assert.doesNotThrow(() => createSecureContext(options));
  }
});

test("unrelated hosts cannot inherit the Supabase trust anchor", () => {
  for (const hostname of ["db.abc.supabase.co.evil.example", "evilsupabase.co", "pooler.supabase.com.evil.example", "other.example"]) {
    assert.deepEqual(databaseTlsOptions(`postgres://user:pass@${hostname}/db`, "ignored"), { rejectUnauthorized: true });
  }
});
test("operator CA override handles escaped line endings and fails closed for invalid certs", () => {
  const url = "postgres://user@db.abc.supabase.co/postgres";
  const ca = databaseTlsOptions(url, "").ca;
  assert.equal(databaseTlsOptions(url, ca.replaceAll("\n", "\\n")).ca, ca);
  // No CA fallback to insecure settings when an override is supplied.
  assert.deepEqual(databaseTlsOptions(url, "invalid"), { rejectUnauthorized: true, ca: "invalid" });
});
