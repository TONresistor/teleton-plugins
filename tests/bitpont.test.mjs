import assert from "node:assert/strict";
import test from "node:test";
import { tools } from "../plugins/bitpont/index.js";

const [swap, bridge, split] = tools();

function stub(t, handler) {
  return t.mock.method(globalThis, "fetch", async (url, opts) => {
    assert.equal(opts.redirect, "error");
    assert.equal(opts.method, "POST");
    return Response.json({ state: "available", data: handler(url, JSON.parse(opts.body)) });
  });
}

test("all tools are direct-message reads and reject invalid inputs locally", async (t) => {
  const request = stub(t, () => assert.fail());
  for (const tool of tools()) {
    assert.equal(tool.scope, "dm-only");
    assert.equal(tool.category, "data-bearing");
  }
  for (const [tool, input] of [
    [swap, { sell: "SOL", amount: "0" }], [swap, { sell: "BTC", amount: "1" }],
    [bridge, { source: "base", amount: "0.0000001" }], [bridge, { source: "other", amount: "1" }],
    [split, { amount: "2", weights: [1, 0] }], [split, { amount: "3", weights: Array(21).fill(1) }],
  ]) assert.equal((await tool.execute(input)).success, false);
  assert.equal(request.mock.callCount(), 0);
});

test("swaps preserve SOL input and scale the USDC minimum", async (t) => {
  stub(t, (url, body) => {
    assert.equal(url, "https://www.bitpont.com/api/v1/agent/swap/network-quote");
    assert.equal(body.amount, "0.1");
    assert.equal(body.network, "solana");
    return { workspace: "/swap/sol/usdc/", quote: {
      amount: "100000000", inputMint: body.from, outputMint: body.to, slippageBps: 50,
      minOut: "6000001", outAmount: "6020000", submitted: false,
    } };
  });
  const result = await swap.execute({ sell: "SOL", amount: "0.1" });
  assert.equal(result.data.minimum, "6.000001");
  assert.equal(result.data.reviewUrl, "https://www.bitpont.com/swap/sol/usdc/#swap-workspace");
});

test("bridge uses exact base units, preserves the extra fee and rejects a different route", async (t) => {
  const fee = { amount: "1000000000000000", decimals: 18, symbol: "ETH" };
  let path = "/bridge/base/usdc/solana/usdc/";
  let expiresAt = Date.now() + 30_000;
  stub(t, (url, body) => {
    assert.equal(url, "https://www.bitpont.com/api/v1/agent/bridge/quote");
    assert.equal(body.amount, "100000001");
    assert.equal(body.sourceChain, "evm:8453");
    assert.equal(body.destinationChain, "solana:mainnet");
    return {
      amount: body.amount, source: { chainId: body.sourceChain, address: body.from, decimals: 6 },
      destination: { chainId: body.destinationChain, address: body.to, decimals: 6 },
      outAmount: "99000001", minOut: "99000000", submitted: false, reviewUrl: path,
      additionalSourceFee: fee, expiresAt,
    };
  });
  const input = { source: "base", amount: "100.000001" };
  const result = await bridge.execute(input);
  assert.deepEqual(result.data.additionalSourceFee, fee);
  assert.equal(result.data.expiresAtMs, expiresAt);
  assert.equal(result.data.reviewUrl, "https://www.bitpont.com/bridge/base/usdc/solana/usdc/#bridgeTicket");
  for (expiresAt of [Date.now() - 1, null, undefined, "invalid"]) {
    assert.equal((await bridge.execute(input)).success, false);
  }
  expiresAt = Date.now() + 30_000;
  path = "/bridge/solana/usdc/base/usdc/";
  assert.equal((await bridge.execute(input)).success, false);
});

test("split restores order, excludes extra fields and refuses a missing micro-unit", async (t) => {
  let first = "33.333333";
  stub(t, (url, body) => {
    assert.equal(url, "https://www.bitpont.com/api/v1/agent/treasury/programs/allocate-payout");
    assert.deepEqual(body, { amount: "100", members: [{ id: "01", weight: 1 }, { id: "02", weight: 2 }] });
    return { total: "100", shares: [{ id: "02", amount: "66.666667" }, { id: "01", amount: first }] };
  });
  const input = { amount: "100", weights: [1, 2], extra: "unused" };
  assert.deepEqual((await split.execute(input)).data.sharesUsdc, ["33.333333", "66.666667"]);
  first = "33.333332";
  assert.equal((await split.execute(input)).success, false);
});

test("an unavailable service returns no link or error body", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("details", { status: 503 }));
  const result = await swap.execute({ sell: "USDC", amount: "100" });
  assert.equal(result.success, false);
  assert.equal(result.data, undefined);
  assert.doesNotMatch(result.error, /details/);
});
