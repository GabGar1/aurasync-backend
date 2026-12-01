import { describe, it } from "node:test";
import assert from "node:assert";
import { isProduction, assertSecureConfig, parseAllowedOrigins, clampLimit, clampPage, resolveRateLimit, pathOnly, resolveLoggerOptions, serializeRequest, serializeError } from "./config.js";

const PROD_SECRETS = {
  NODE_ENV: "production",
  JWT_SECRET: "a-very-long-random-secret-value",
  CSRF_SECRET: "another-very-long-random-secret-value",
  ALLOWED_ORIGINS: "https://app.example.com",
};

describe("config helpers", () => {
  it("detects production", () => {
    assert.strictEqual(isProduction({ NODE_ENV: "production" }), true);
    assert.strictEqual(isProduction({}), false);
  });

  it("accepts real secrets in production", () => {
    assert.doesNotThrow(() => assertSecureConfig(PROD_SECRETS));
  });

  it("requires ALLOWED_ORIGINS in production", () => {
    const { ALLOWED_ORIGINS: _omit, ...withoutOrigins } = PROD_SECRETS;
    assert.throws(() => assertSecureConfig(withoutOrigins), /ALLOWED_ORIGINS/);
  });

  it("rejects missing JWT_SECRET in production", () => {
    assert.throws(() => assertSecureConfig({ NODE_ENV: "production", CSRF_SECRET: "x" }), /JWT_SECRET/);
  });

  it("rejects missing CSRF_SECRET in production", () => {
    assert.throws(() => assertSecureConfig({ NODE_ENV: "production", JWT_SECRET: "x" }), /CSRF_SECRET/);
  });

  it("rejects placeholder change-me secrets in production", () => {
    assert.throws(() => assertSecureConfig({
      NODE_ENV: "production",
      JWT_SECRET: "change-me-to-a-random-secret",
      CSRF_SECRET: "x",
    }), /JWT_SECRET/);
  });

  it("does not enforce secrets outside production", () => {
    assert.doesNotThrow(() => assertSecureConfig({}));
  });

  it("parses ALLOWED_ORIGINS as a comma list", () => {
    assert.deepStrictEqual(
      parseAllowedOrigins({ ALLOWED_ORIGINS: "https://a.com, https://b.com" }),
      ["https://a.com", "https://b.com"]
    );
  });

  it("has no hardcoded origin fallback in production", () => {
    assert.deepStrictEqual(parseAllowedOrigins({ NODE_ENV: "production" }), []);
  });

  it("falls back to dev origins when unset", () => {
    assert.deepStrictEqual(parseAllowedOrigins({}), ["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:8080"]);
  });

  it("clamps pagination limits", () => {
    assert.strictEqual(clampLimit(undefined, 10), 10);
    assert.strictEqual(clampLimit(999, 10), 100);
    assert.strictEqual(clampLimit(0, 10), 1);
    assert.strictEqual(clampLimit(-5, 10), 1);
  });

  it("clamps pagination pages to a positive integer", () => {
    assert.strictEqual(clampPage(undefined), 1);
    assert.strictEqual(clampPage(0), 1);
    assert.strictEqual(clampPage(-3), 1);
    assert.strictEqual(clampPage(2.7), 2);
    assert.strictEqual(clampPage(7), 7);
  });

  it("uses a generous global rate limit by default", () => {
    assert.deepStrictEqual(resolveRateLimit({}), { max: 300, timeWindow: "1 minute" });
  });

  it("reads the global rate limit from the environment", () => {
    assert.deepStrictEqual(
      resolveRateLimit({ RATE_LIMIT_MAX: "50", RATE_LIMIT_WINDOW: "30 seconds" }),
      { max: 50, timeWindow: "30 seconds" }
    );
    assert.deepStrictEqual(resolveRateLimit({ RATE_LIMIT_MAX: "abc" }).max, 300);
  });

  it("drops the query string from logged paths (searches carry names and e-mails)", () => {
    assert.strictEqual(pathOnly("/api/customers?search=maria%40mail.com&page=2"), "/api/customers");
    assert.strictEqual(pathOnly("/api/orders"), "/api/orders");
    assert.strictEqual(pathOnly(undefined), "");
  });

  it("logs requests with method and path only: no query, IP or headers", () => {
    const request = {
      method: "GET",
      url: "/api/customers?search=maria",
      ip: "203.0.113.7",
      headers: { cookie: "aurasync_token=secret", authorization: "Bearer secret" },
    };
    assert.deepStrictEqual(serializeRequest(request), { method: "GET", url: "/api/customers" });
    assert.strictEqual(resolveLoggerOptions({}).serializers?.req, serializeRequest);
  });

  it("logs errors without request config (an axios error carries the Nuvemshop token in its headers)", () => {
    const httpError = Object.assign(new Error("Request failed with status code 401"), {
      code: "ERR_BAD_REQUEST",
      config: { headers: { Authentication: "bearer store-token" } },
      response: { status: 401, data: { description: "store details" } },
    });
    const wrapped = Object.assign(new Error("Failed to integrate orders with Nuvemshop", { cause: httpError }), { statusCode: 502 });

    const logged = serializeError(wrapped);
    assert.strictEqual(resolveLoggerOptions({}).serializers?.err, serializeError);
    const text = JSON.stringify(logged);
    assert.ok(!text.includes("store-token"), text);
    assert.ok(!text.includes("store details"), text);
    assert.strictEqual(logged.message, "Failed to integrate orders with Nuvemshop");
    assert.strictEqual(logged.statusCode, 502);
    assert.strictEqual(logged.cause?.message, "Request failed with status code 401");
    assert.strictEqual(logged.cause?.status, 401);
  });

  it("reads the log level from LOG_LEVEL, info by default", () => {
    assert.strictEqual(resolveLoggerOptions({}).level, "info");
    assert.strictEqual(resolveLoggerOptions({ LOG_LEVEL: "warn" }).level, "warn");
  });
});