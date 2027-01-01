const HOST = "https://www.bitpont.com";
const SOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BASE_USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";

export const manifest = {
  name: "bitpont",
  version: "1.0.0",
  sdkVersion: "^2.0.0",
  description: "Preview SOL swaps, USDC bridges and weighted payout splits without a wallet.",
};

async function preview(path, body) {
  const response = await fetch(HOST + "/api/v1/agent/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Request failed");
  const result = await response.json();
  if (result.state !== "available" || !result.data) throw new Error("Unavailable");
  return result.data;
}

function units(value, decimals = 6) {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,8})(\.\d{1,9})?$/.test(value)) {
    throw new Error("Invalid decimal");
  }
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) throw new Error("Excess precision");
  return BigInt(whole + fraction.padEnd(decimals, "0"));
}

function display(value, decimals) {
  if (typeof value !== "string" || !/^[1-9]\d{0,23}$/.test(value)) throw new Error("Invalid output");
  const digits = value.padStart(decimals + 1, "0");
  return digits.slice(0, -decimals) + "." + digits.slice(-decimals);
}

function output(quote, decimals, path) {
  const estimated = display(quote.outAmount, decimals);
  const minimum = display(quote.minOut, decimals);
  if (quote.submitted !== false || BigInt(quote.minOut) > BigInt(quote.outAmount)) {
    throw new Error("Unexpected preview");
  }
  return {
    estimated, minimum, feeBps: quote.fee?.bps ?? null,
    reviewUrl: HOST + path,
    notice: "Preview only. Enter the amount again and check the new quote, fees and gas.",
  };
}

async function swap({ sell, amount }) {
  if (sell !== "SOL" && sell !== "USDC") throw new Error("Invalid asset");
  const sol = sell === "SOL";
  const from = sol ? SOL : USDC;
  const to = sol ? USDC : SOL;
  const input = units(amount, sol ? 9 : 6);
  if (!input) throw new Error("Zero input");
  const path = sol ? "/swap/sol/usdc/" : "/swap/usdc/sol/";
  const { workspace, quote } = await preview("swap/network-quote", {
    network: "solana", from, to, amount, slippageBps: 50,
  });
  if (workspace !== path || quote.inputMint !== from || quote.outputMint !== to ||
      quote.amount !== String(input) || quote.slippageBps !== 50) throw new Error("Wrong pair");
  return {
    sell, amount, receive: sol ? "USDC" : "SOL",
    ...output(quote, sol ? 6 : 9, path + "#swap-workspace"),
  };
}

async function bridge({ source, amount }) {
  if (source !== "base" && source !== "solana") throw new Error("Invalid source");
  const base = source === "base";
  const destination = base ? "solana" : "base";
  const sourceChain = base ? "evm:8453" : "solana:mainnet";
  const destinationChain = base ? "solana:mainnet" : "evm:8453";
  const from = base ? BASE_USDC : USDC;
  const to = base ? USDC : BASE_USDC;
  const input = units(amount);
  if (!input) throw new Error("Zero input");
  const path = "/bridge/" + source + "/usdc/" + destination + "/usdc/";
  const quote = await preview("bridge/quote", {
    sourceChain, destinationChain, from, to, amount: String(input), slippageBps: 50,
  });
  if (!Number.isSafeInteger(quote.expiresAt) || quote.expiresAt <= Date.now() ||
      quote.reviewUrl !== path || quote.amount !== String(input) ||
      quote.source.chainId !== sourceChain || quote.destination.chainId !== destinationChain ||
      quote.source.address !== from || quote.destination.address !== to ||
      quote.source.decimals !== 6 || quote.destination.decimals !== 6) throw new Error("Wrong route");
  const fee = quote.additionalSourceFee;
  return {
    source, destination, amount, asset: "USDC", expiresAtMs: quote.expiresAt,
    additionalSourceFee: fee ? { amount: fee.amount, decimals: fee.decimals, symbol: fee.symbol } : null,
    ...output(quote, 6, path + "#bridgeTicket"),
  };
}

async function split({ amount, weights }) {
  const total = units(amount);
  if (!total || !Array.isArray(weights) || weights.length < 2 || weights.length > 20 ||
      weights.some(w => !Number.isInteger(w) || w < 1 || w > 1_000_000)) throw new Error("Invalid split");
  const members = weights.map((weight, i) => ({ id: String(i + 1).padStart(2, "0"), weight }));
  const result = await preview("treasury/programs/allocate-payout", { amount, members });
  if (units(result.total) !== total || result.shares.length !== members.length) throw new Error("Wrong total");
  // The service may return shares in remainder order. Keep the caller's order.
  const byId = new Map(result.shares.map(s => [s.id, s.amount]));
  const shares = members.map(({ id }) => byId.get(id));
  if (shares.reduce((sum, share) => sum + units(share), 0n) !== total) throw new Error("Incomplete split");
  return {
    totalUsdc: amount, sharesUsdc: shares,
    reviewUrl: HOST + "/treasury/bulk-payments/",
    notice: "In input order. No recipients, payment file or transactions were created.",
  };
}

const amount = { type: "string", minLength: 1, maxLength: 19, description: "Positive decimal in whole input tokens." };

function tool(name, description, properties, run) {
  return {
    name, description, scope: "dm-only", category: "data-bearing",
    parameters: { type: "object", properties, additionalProperties: false, required: Object.keys(properties) },
    async execute(params) {
      try {
        return { success: true, data: await run(params) };
      } catch {
        return { success: false, error: "No valid preview. Check asset, amount and precision or retry later." };
      }
    },
  };
}

export const tools = () => [
  tool("bitpont_swap_quote", "Preview a SOL to USDC or USDC to SOL swap on Solana.", {
    sell: { type: "string", enum: ["SOL", "USDC"] }, amount,
  }, swap),
  tool("bitpont_bridge_quote", "Preview a USDC transfer between Base and Solana via deBridge.", {
    source: { type: "string", enum: ["base", "solana"] }, amount,
  }, bridge),
  tool("bitpont_payout_split", "Split a USDC budget by integer weights without sending funds.", {
    amount, weights: {
      type: "array", minItems: 2, maxItems: 20,
      items: { type: "integer", minimum: 1, maximum: 1000000 },
    },
  }, split),
];
