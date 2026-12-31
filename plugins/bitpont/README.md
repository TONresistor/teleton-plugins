# Bitpont previews

Use these tools in direct messages to check a quote or plan a USDC split. The plugin needs no configuration, API key, wallet or Telegram permissions. It never signs, builds or submits transactions.

| Tool | Example input | Result |
| --- | --- | --- |
| `bitpont_swap_quote` | `{"sell":"SOL","amount":"0.1"}` | Estimated and minimum output for SOL to USDC on Solana. Set `sell` to `USDC` for the reverse. |
| `bitpont_bridge_quote` | `{"source":"base","amount":"100"}` | USDC to Solana via deBridge, including any additional source fee. Set `source` to `solana` for the reverse. |
| `bitpont_payout_split` | `{"amount":"100","weights":[1,2]}` | USDC shares of 33.333333 and 66.666667 in the order supplied. |

Pass a positive decimal string with up to nine whole digits and up to nine decimals for SOL or six for USDC. A split accepts 2 to 20 integer weights from 1 to 1,000,000.

## Data sent and manual review

Each call makes one HTTPS request to [Bitpont's public API](https://www.bitpont.com/developers/api-reference/). Quotes use the pair, amount and a 50 basis point slippage setting. The split uses the total and numbered weights. Do not enter recipient details. The plugin sends no chat identifiers or wallet addresses.

A quote can expire or become unavailable. Check any additional source fee separately in its token's smallest units. The returned link opens the [swap](https://www.bitpont.com/swap/sol/usdc/#swap-workspace) or [bridge](https://www.bitpont.com/bridge/base/usdc/solana/usdc/#bridgeTicket) pair. Re-enter the amount and review the current quote, [fees](https://www.bitpont.com/fees/) and gas before making a decision.

[Bulk payments](https://www.bitpont.com/treasury/bulk-payments/) opens a network selector. You must still choose the network and enter and verify recipients and amounts yourself. No payment instructions are transferred to the site.

Bitpont is operated by LiMiT.
