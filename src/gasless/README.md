# Gasless Module (`src/gasless/`)

Isolated, feature-flagged gasless execution layer for **Swap**, **Send**, and future dApp flows.

- **Path A (Intent-based, no Pimlico):** `OneInchFusionProvider` (same-chain) & `OneInchFusionPlusProvider` (cross-chain), using your existing backend 1inch proxy (`fetchApiResponseFromProxy`). Uses EIP-2612 `permit` when supported; falls back to Path B (`Pimlico7702Provider`) for `approve()` if the user has 0 native gas.
- **Path B (Sponsored gas via Pimlico):** `src/gasless/pimlico/Pimlico7702Provider.ts` (`viem` + `permissionless.js` + EIP-7702 + ERC-7677). **All Pimlico imports are strictly isolated inside `src/gasless/pimlico/`.**

---

## 1. Environment Variables

| Variable               | Scope                                      | Description                                                                                                                  |
| :--------------------- | :----------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| `VITE_GASLESS_ENABLED` | Frontend (`VITE_*`)                        | Set to `true` to enable the isolated gasless flow. When `false` or unset, the swap behaves identically to the original flow. |
| `PIMLICO_API_KEY`      | **Server-only** (`api/gasless/pimlico.ts`) | Pimlico API key used by the Vercel serverless proxy. Never expose this in `VITE_*` variables.                                |

> **Note on 1inch:** `OneInchFusionProvider` and `OneInchFusionPlusProvider` reuse your existing backend proxy (`VITE_BASE_SERVER_URL_*` `/swap/1inch/*`), so `ONEINCH_API_KEY` remains on your existing backend.

---

## 2. How to Enable

1. Set `VITE_GASLESS_ENABLED=true` in `.env.local` (or Vercel environment variables).
2. Set `PIMLICO_API_KEY=<your-key>` in your Vercel server environment variables.
3. Deploy (or run `vercel dev` locally so `/api/gasless/pimlico` is active).

---

## 3. What Our Chrome Extension & Mobile App (WalletConnect) Must Expose

Because our wallet is a seed-phrase EOA wallet and the user's address must **never** change, our extension and mobile app should expose the following JSON-RPC methods over EIP-1193 / WalletConnect v2:

### A. Capability Discovery (Required)

- **Method:** `wallet_getCapabilities` (EIP-5792)
- **Params:** `[address: "0x..."]`
- **Response:** Per-chain capability map (hex chainId keys, e.g. `"0x1"`, `"0x2105"`, `"0xaa36a7"`):
  ```json
  {
    "0x2105": {
      "paymasterService": { "supported": true },
      "eip7702": { "supported": true, "method": "wallet_signAuthorization" }
    }
  }
  ```

### B. Option 1 — EIP-5792 + ERC-7677 Batched Calls (Preferred)

- **Method:** `wallet_sendCalls`
- **Params:**
  ```json
  [
    {
      "version": "1.0",
      "chainId": "0x2105",
      "from": "0x...",
      "calls": [{ "to": "0x...", "data": "0x...", "value": "0x0" }],
      "capabilities": {
        "paymasterService": {
          "url": "https://<your-site>/api/gasless/pimlico?chainId=8453",
          "context": { "token": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" }
        }
      }
    }
  ]
  ```
- **Method:** `wallet_getCallsStatus`
- **Params:** `[bundleId: string]`
- **Response:** `{ "status": "PENDING" | "CONFIRMED", "receipts": [{ "transactionHash": "0x..." }] }`

### C. Option 2 — EIP-7702 Authorization Signing (Fallback if `wallet_sendCalls` is not implemented)

- **Method:** `wallet_signAuthorization` (or custom method declared in `capabilities[chainId].eip7702.method`)
- **Params:**
  ```json
  [
    {
      "chainId": "0x2105",
      "contractAddress": "0xe6Cae83BdE06E4c305530e199D7217f42808555B",
      "from": "0x..."
    }
  ]
  ```
  > **Security:** The website only allows Pimlico's audited `Simple7702Account` (`0xe6Cae83BdE06E4c305530e199D7217f42808555B`) and rejects any other delegation address.

### D. EIP-712 Typed Data Signing (Already Supported)

- **Method:** `eth_signTypedData_v4`
- **Params:** `[address: "0x...", typedDataJsonString: string]` (used for 1inch Fusion, Fusion+, and EIP-2612 Permit).

---

## 4. Reusing Gasless in Send / Transfer / Other Flows

Any component can execute gasless batched calls using `useGaslessSwap().executeSponsoredCalls(...)` and `buildErc20TransferCall(...)`:

```ts
import { GaslessSwapModal, useGaslessSwap } from '@/gasless';
import { buildErc20TransferCall } from '@/gasless/pimlico';

const gasless = useGaslessSwap();
const call = buildErc20TransferCall(tokenAddress, recipientAddress, amountWei);
await gasless.executeSponsoredCalls({
  chainId,
  senderAddress,
  calls: [call],
  walletProvider,
});
```

---

## 5. How to Fully Remove the Feature

1. Delete `src/gasless/` and `api/gasless/`.
2. Remove the `useGaslessSwap` import, hook call, and `<GaslessSwapModal />` block in `src/modules/evm/feature/swap/components/SwapAssets.tsx`.
3. Optionally remove `viem` and `permissionless` from `package.json` and the `api/` exclusion in `vercel.json`.
