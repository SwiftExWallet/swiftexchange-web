# Swiftex Wallet Exchange

**Institutional-Grade Non-Custodial Multi-Chain DeFi Trading Platform & Perpetual Futures**

[![React](https://img.shields.io/badge/React-18.3-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-7.1-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.2-38B2AC?logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![Stellar SDK](https://img.shields.io/badge/Stellar_SDK-v14.4-black?logo=stellar&logoColor=white)](https://stellar.org/)
[![Ethers.js](https://img.shields.io/badge/Ethers.js-v6.15-blue)](https://docs.ethers.org/v6/)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![Perps Status](https://img.shields.io/badge/Perps_Status-Live-brightgreen.svg)](https://swiftexchange.io)
[![Stellar Vaults](https://img.shields.io/badge/Stellar_Vaults-DeFindex_Soroban-blueviolet.svg)](https://stellar.expert/explorer/public)

[Live Web Platform](https://swiftexchange.io) • [iOS App Store](https://apps.apple.com/us/app/swiftex-wallet/id6759080930) • [Google Play](https://play.google.com/store/apps/details?id=org.app.swiftEx.wallet&pcampaignid=web_share) • [Discord](https://discord.com/invite/TkZrnv97MV)

---

## 📖 Table of Contents

- [Overview](#-overview)
  - [Two Ecosystems, One Interface: EVM & Stellar Unified](#-two-ecosystems-one-interface-evm--stellar-unified)
- [Mobile Applications](#-mobile-applications)
- [Screenshots](#-screenshots)
- [Supported Networks & Ecosystems](#-supported-networks--ecosystems)
- [Perpetual Futures Trading (Aster DEX)](#-perpetual-futures-trading-aster-dex)
- [Stellar Soroban Yield Vaults & Strategy Contracts](#-stellar-soroban-yield-vaults--strategy-contracts)
- [System Architecture](#-system-architecture)
  - [High-Level Architecture Diagram](#high-level-architecture-diagram)
  - [Aster Perpetual Trading Lifecycle](#aster-perpetual-trading-lifecycle)
  - [WalletConnect Transaction & Broadcast Flow](#walletconnect-transaction--broadcast-flow)
  - [Stellar Direct SDK Integration](#stellar-direct-sdk-integration)
- [Key Features](#-key-features)
- [User Journey](#-user-journey)
- [Technology Stack](#️-technology-stack)
- [Getting Started](#-getting-started)
- [Environment Configuration](#-environment-configuration)
- [Security & Risk Model](#-security--risk-model)
- [Project Directory Structure](#-project-directory-structure)
- [Roadmap](#-roadmap)
- [License](#-license)
- [Support & Community](#-support--community)

---

## 🌟 Overview

**Swiftex Wallet Exchange** is an open-source, non-custodial decentralized trading hub connecting the EVM ecosystem and the Stellar Network into a single, unified interface.

Swiftex gives traders complete sovereign control of their private keys while delivering a CEX-grade user experience: manage assets across 7+ major EVM chains and Stellar, execute cross-chain swaps, bridge assets, earn yield through Stellar Soroban vaults, and trade perpetual derivatives on Aster DEX with zero repetitive wallet approval popups.

### 🌐 Two Ecosystems, One Interface: EVM & Stellar Unified

Swiftex gives users the unique capability to connect and manage **both EVM and Stellar wallets simultaneously** under a single, non-custodial interface:

```mermaid
flowchart TD
    subgraph Wallets["🔑 User's Self-Custodial Wallets"]
        W1["EVM Wallet (MetaMask, Coinbase, WalletConnect)"]
        W2["Stellar Wallet (Freighter, Albedo, WalletConnect)"]
    end

    subgraph App["🛡️ SwiftEx Unified Platform"]
        direction TB
        UI1["Multi-Chain Portfolio View"]
        UI2["Aster Perps Trading (Live)"]
        UI3["Stellar Soroban Yield Vaults"]
    end

    subgraph Ecosystems["⛓️ Direct Blockchain Interactions"]
        subgraph EVM["EVM Ecosystem (7+ Chains)"]
            E1["Deep Liquidity & Native Swaps"]
            E2["Aster Perps Futures (Live)"]
        end
        subgraph Stellar["Stellar Network & Soroban"]
            S1["Sub-Second Settlement (<5s) & Micro-Fees"]
            S2["Soroban Smart Contracts & Native Tokens"]
        end
    end

    W1 --> App
    W2 --> App

    App --> EVM
    App --> Stellar
```

- **EVM Capability:** Connect any EVM wallet (via WalletConnect v2, MetaMask, etc.) to trade institutional perpetual futures on Aster DEX with zero repetitive popups, execute spot swaps, and manage balances across 7+ major EVM chains.
- **Stellar & Soroban Capability:** Connect your Stellar account to access ultra-fast settlement (<$0.0001 fees), native SDEX order book liquidity, and native **Soroban Smart Contracts** including upgradable **DeFindex** yield vaults.
- **Unified Multi-Wallet Experience:** Instead of juggling separate wallet extensions or opening different websites for EVM and Stellar, Swiftex lets you use both networks side-by-side in one place while you always retain 100% self-custody of your private keys.

---

## 📱 Mobile Applications

Swiftex is available on both iOS and Android. Trade, swap, and manage assets directly from your mobile device:

- 🍏 **iOS (App Store)**: [Download on Apple App Store](https://apps.apple.com/us/app/swiftex-wallet/id6759080930)
- 🤖 **Android (Google Play)**: [Get it on Google Play](https://play.google.com/store/apps/details?id=org.app.swiftEx.wallet&pcampaignid=web_share)

---

## 📸 Screenshots

<p align="center">
  <img src="https://res.cloudinary.com/dz1xabyjf/image/upload/v1788755051/Screenshot_2026-09-07_at_9.47.44_AM_mpzycz.webp" width="48%" alt="Dashboard" />
  <img src="https://res.cloudinary.com/dz1xabyjf/image/upload/v1788755050/Screenshot_2026-09-07_at_9.44.44_AM_y0o8qo.webp" width="48%" alt="Trading View" />
</p>
<p align="center">
  <img src="https://res.cloudinary.com/dz1xabyjf/image/upload/v1788755050/Screenshot_2026-09-07_at_9.44.15_AM_iezbgr.webp" width="48%" alt="Swap Screen" />
  <img src="https://res.cloudinary.com/dz1xabyjf/image/upload/v1788755049/Screenshot_2026-09-07_at_9.43.32_AM_puwb0x.webp" width="48%" alt="Wallet Connect" />
</p>

---

## 🌐 Supported Networks & Ecosystems

Swiftex natively connects to **7 EVM networks** alongside the **Stellar Network**, providing an expansive cross-chain asset universe:

| Network               | Chain ID / Type    | Native Gas Token | Supported Capabilities                                            | Aster Perps Bridge | Explorer                                        |
| :-------------------- | :----------------- | :--------------- | :---------------------------------------------------------------- | :----------------: | :---------------------------------------------- |
| **Ethereum**          | `1` (EVM Mainnet)  | ETH              | Balance, Transfer, Swaps, Cross-Chain Bridge                      |       ✅ Yes       | [Etherscan](https://etherscan.io)               |
| **Arbitrum One**      | `42161` (EVM L2)   | ETH              | Balance, Transfer, Swaps, Cross-Chain Bridge                      |       ✅ Yes       | [Arbiscan](https://arbiscan.io)                 |
| **BNB Smart Chain**   | `56` (EVM L1)      | BNB              | Balance, Transfer, Swaps, Cross-Chain Bridge                      |       ✅ Yes       | [BscScan](https://bscscan.com)                  |
| **Polygon PoS**       | `137` (EVM L1/L2)  | POL              | Balance, Transfer, Swaps, Cross-Chain Bridge                      |         —          | [PolygonScan](https://polygonscan.com)          |
| **Avalanche C-Chain** | `43114` (EVM L1)   | AVAX             | Balance, Transfer, Swaps, Cross-Chain Bridge                      |         —          | [Snowtrace](https://snowtrace.io)               |
| **Base**              | `8453` (EVM L2)    | ETH              | Balance, Transfer, Swaps, Cross-Chain Bridge                      |         —          | [BaseScan](https://basescan.org)                |
| **Optimism**          | `10` (EVM L2)      | ETH              | Balance, Transfer, Swaps, Cross-Chain Bridge                      |         —          | [OP Etherscan](https://optimistic.etherscan.io) |
| **Stellar**           | `pubnet` (Non-EVM) | XLM              | AMM Swaps, Order Book Trading, Trustlines, Bridge, Soroban Vaults |         —          | [StellarExpert](https://stellar.expert)         |

---

## 📈 Perpetual Futures Trading (Aster DEX)

> [!TIP]  
> **Status: Live on Production**  
> Perpetual futures trading powered by the Aster DEX protocol is live in production, featuring one-click Agent Wallet execution, cross and isolated margin modes, and real-time WebSocket order books and position tracking.

### How Swiftex Integrates Aster DEX

Swiftex interacts with Aster's high-performance perpetual architecture (Chain ID `1666`) while preserving full non-custodial integrity:

1. **Ephemeral Agent Wallet (One-Click Trading)**:
   - Users sign a one-time cryptographic authorization (EIP-712 / personal_sign) using their primary EVM wallet.
   - An ephemeral **Agent Wallet session key** is generated in browser memory.
   - The agent key is authorized **strictly for order creation and cancellation** — it has **zero permission to transfer, withdraw, or siphon collateral**.
   - Traders execute orders instantly without annoying wallet popups for every single trade.
   - Session keys automatically wipe on tab closure and can be revoked on-chain at any moment.

2. **Cross-Chain Collateral Bridging**:
   - Collateral deposits route directly into official Aster vault bridge contracts on **Ethereum**, **BNB Smart Chain**, or **Arbitrum One**.
   - Collateral credits on-chain directly to the trader's Aster account.

3. **Institutional Order Execution**:
   - **Order Types**: `MARKET`, `LIMIT`, `STOP`, `STOP_MARKET`, `TAKE_PROFIT`, `TAKE_PROFIT_MARKET`, `CHASE`, and `BATCH_ORDERS`.
   - **Margin Modes**: Full support for both **Cross Margin** and **Isolated Margin**.
   - **Multi-Asset Margin Mode**: Leverage equity across multiple supported deposit assets.
   - **Dynamic Leverage**: Configurable leverage brackets tailored to market volatility.

4. **Low-Latency Streaming**:
   - Dedicated WebSocket connection (`wss://fstream.asterdex.com/ws`) streams live aggregated trades, real-time depth diffs, and 24hr tickers.
   - User data stream tracks open orders, position risk, liquidation warnings, and realized/unrealized P&L in real time.

---

## 🏦 Stellar Soroban Yield Vaults & Strategy Contracts

Swiftex integrates upgradable single-asset **Soroban Yield Vaults** deployed and managed through **DeFindex** across both **Stellar Mainnet** and **Stellar Testnet** (configured in [`src/modules/stellar/vault/config/vault.config.ts`](src/modules/stellar/vault/config/vault.config.ts)).

### Network & DeFindex Factory Configuration

| Network     | Passphrase                                       | Soroban RPC                           | Horizon URL                           | DeFindex Factory Contract                                                                                                                                               |
| :---------- | :----------------------------------------------- | :------------------------------------ | :------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Mainnet** | `Public Global Stellar Network ; September 2015` | `https://mainnet.sorobanrpc.com`      | `https://horizon.stellar.org`         | [`CA2A544F3C46L76U3G4I6636R5775P34Y775O3QG4N5P7A7E4F2T5A55`](https://stellar.expert/explorer/public/contract/CA2A544F3C46L76U3G4I6636R5775P34Y775O3QG4N5P7A7E4F2T5A55)  |
| **Testnet** | `Test SDF Network ; September 2015`              | `https://soroban-testnet.stellar.org` | `https://horizon-testnet.stellar.org` | [`CDSCWE4GLNBYYTES2OCYDFQA2LLY4RBIAX6ZI32VSUXD7GO6HRPO4A32`](https://stellar.expert/explorer/testnet/contract/CDSCWE4GLNBYYTES2OCYDFQA2LLY4RBIAX6ZI32VSUXD7GO6HRPO4A32) |

### Mainnet Vault & Strategy Contracts (`MAINNET_VAULT_CONFIG`)

| Vault ID               | Vault (`Symbol`)                  | Vault Contract                                                                                                                                                         | Strategy Contract                                                                                                                                                      | Underlying Asset Contract & Issuer                                                                                                                                                                                                                                                                                                                                                           |
| :--------------------- | :-------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `swiftex-usdc-mainnet` | **SwiftEx USDC Vault** (`sxUSDC`) | [`CAU2JVUBWMQJIZGN3RJH5J7MYXDYMZXUHSBMGSUX776M363DASKEKTYF`](https://stellar.expert/explorer/public/contract/CAU2JVUBWMQJIZGN3RJH5J7MYXDYMZXUHSBMGSUX776M363DASKEKTYF) | [`CDB2WMKQQNVZMEBY7Q7GZ5C7E7IAFSNMZ7GGVD6WKTCEWK7XOIAVZSAP`](https://stellar.expert/explorer/public/contract/CDB2WMKQQNVZMEBY7Q7GZ5C7E7IAFSNMZ7GGVD6WKTCEWK7XOIAVZSAP) | **USDC** (7 decimals)<br/>Contract: [`CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75`](https://stellar.expert/explorer/public/contract/CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75)<br/>Issuer: [`GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`](https://stellar.expert/explorer/public/account/GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN) |
| `swiftex-eurc-mainnet` | **SwiftEx EURC Vault** (`sxEURC`) | [`CCP6XFPDALTD7KARBN3RQLT4776SSN4VKI4AOI52DCT4RNJKEA3NXQH7`](https://stellar.expert/explorer/public/contract/CCP6XFPDALTD7KARBN3RQLT4776SSN4VKI4AOI52DCT4RNJKEA3NXQH7) | [`CC5CE6MWISDXT3MLNQ7R3FVILFVFEIH3COWGH45GJKL6BD2ZHF7F7JVI`](https://stellar.expert/explorer/public/contract/CC5CE6MWISDXT3MLNQ7R3FVILFVFEIH3COWGH45GJKL6BD2ZHF7F7JVI) | **EURC** (7 decimals)<br/>Contract: [`CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV`](https://stellar.expert/explorer/public/contract/CDTKPWPLOURQA2SGTKTUQOWRCBZEORB4BWBOMJ3D3ZTQQSGE5F6JBQLV)<br/>Issuer: [`GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2`](https://stellar.expert/explorer/public/account/GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2) |

**Mainnet Governance Roles:**

| Role                  | Address                                                    |
| :-------------------- | :--------------------------------------------------------- |
| **Vault Manager**     | `GDN5C6BOV6IZWH6LIPHSHYGK2DNI7K77OPN5KHOTKCWRVL2EJOMSXVT4` |
| **Rebalance Manager** | `GCYUQDAMSCAROATHWWSGGLRD6AKFVGCNMETQ5WJDTFKQ57HGIPW6CDBJ` |
| **Emergency Manager** | `GCT23BQLGWA77CKEDKDGAMHP2X3YVRUF2IWTLKFJG4ULGJQOOM6KZITW` |
| **Fee Receiver**      | `GCKTFMGOC5MFGSNSY3GKOOV3IGB7HRRWIQWFKVXMVSYY3ATEBSUH5VBS` |

### Testnet Vault & Strategy Contracts (`TESTNET_VAULT_CONFIG`)

| Vault ID             | Vault (`Symbol`)                  | Vault Contract                                                                                                                                                          | Strategy Contract                                                                                                                                                       | Underlying Asset Contract & Issuer                                                                                                                                                                                                                                                                                                                                                              |
| :------------------- | :-------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `swiftex-usdc-vault` | **SwiftEx USDC Vault** (`swUSDC`) | [`CBTKWXDJFXTJBWZRCOWODBR2Y7FPK5A6LX6TI5USVOJCIR6QXUABGDPS`](https://stellar.expert/explorer/testnet/contract/CBTKWXDJFXTJBWZRCOWODBR2Y7FPK5A6LX6TI5USVOJCIR6QXUABGDPS) | [`CALLOM5I7XLQPPOPQMYAHUWW4N7O3JKT42KQ4ASEEVBXDJQNJOALFSUY`](https://stellar.expert/explorer/testnet/contract/CALLOM5I7XLQPPOPQMYAHUWW4N7O3JKT42KQ4ASEEVBXDJQNJOALFSUY) | **USDC** (7 decimals)<br/>Contract: [`CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU`](https://stellar.expert/explorer/testnet/contract/CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU)<br/>Issuer: [`GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56`](https://stellar.expert/explorer/testnet/contract/GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56) |

**Testnet Governance Roles:**

| Role                  | Address                                                    |
| :-------------------- | :--------------------------------------------------------- |
| **Vault Manager**     | `GBGTSXNXED7NYEDCHVQZ7FF3J2QHPYFI3DA5UOZIFIHBQ444RA6NOTPY` |
| **Rebalance Manager** | `GC5NTTVH3VTWLYIE2OX4WK7KKDGWQHZFWYJVOQTMBSNVFOKID7XXDQ75` |
| **Emergency Manager** | `GBWSVCCTWXP2Y6FT22HQL37GTJJLKZQGW2ZMNUTTF2QGHJ7XHTS34YXD` |
| **Fee Receiver**      | `GA75EEBNJHRGABDM2FDVDMXAPXWULBHTHX7Q7LVWTFHVLAKWC4YOKOPY` |

---

## 🏗️ System Architecture

### High-Level Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Frontend Client (React 18 + TypeScript + Vite 7)"]
        UI["UI Layer: Views, Modals & TradingView Charts"]
        State["State Management: Zustand Global Store"]
        AgentKey["Ephemeral Agent Key (In-Memory Session Signer)"]
        WC["WalletConnect v2 Provider (MetaMask, Coinbase, etc.)"]
    end

    subgraph Adapters["Protocol & Blockchain Adapters"]
        EVMAdapter["EVM Service & Transaction Manager (Ethers.js v6)"]
        StellarAdapter["Stellar Base Service (@stellar/stellar-sdk v14)"]
        AsterAdapter["Aster Client, WebSocket Engine & Signer"]
    end

    subgraph Infrastructure["Network & Infrastructure Layer"]
        Proxy["Swiftex Authenticated Proxy (RPC Routing, Auth & Rate Limiting)"]
        StellarHorizon["Direct Public Stellar Horizon & Soroban RPC (No Proxy)"]
        AsterNodes["Aster REST API (fapi) & WebSocket (fstream)"]
        EVMChains["EVM Blockchains (ETH, ARB, BSC, POL, AVAX, BASE, OP)"]
        StellarNetwork["Stellar Network (Ledgers, AMMs, SDEX Order Books)"]
    end

    UI --> State
    State --> EVMAdapter
    State --> StellarAdapter
    State --> AsterAdapter
    AgentKey --> AsterAdapter
    WC --> EVMAdapter

    EVMAdapter --> Proxy
    Proxy --> EVMChains

    StellarAdapter -->|Direct SDK Connection| StellarHorizon
    StellarHorizon --> StellarNetwork

    AsterAdapter --> AsterNodes
    EVMAdapter -->|Collateral Deposit Bridges| AsterNodes
```

### Aster Perpetual Trading Lifecycle

```
[User Connects EVM Wallet]
            │
            ▼
[One-Time EIP-712 Sign: Authorize Agent Key]
   • Generates session trading key in browser memory
   • Granted trading-only scope (NO withdrawal rights)
            │
            ▼
[Deposit Collateral via EVM Bridge (ETH / BSC / ARB)]
   • Funds credited to user's Aster on-chain margin balance
            │
            ▼
[Configure Trade]
   • Select Margin: Cross Margin or Isolated Margin
   • Select Asset Mode: Single-Asset or Multi-Asset
   • Set Leverage & Order Type (Market / Limit / Stop / Chase)
            │
            ▼
[Instant Order Submission]
   • Signed locally by in-memory Agent Wallet (No wallet popup!)
   • Routed to Aster matching engine via REST (fapi)
            │
            ▼
[Real-Time Position Monitoring]
   • Aster WebSocket stream (fstream) feeds live P&L, depth, and fills
   • User can modify, chase, or close positions instantly
```

### WalletConnect Transaction & Broadcast Flow

The following diagram illustrates how EVM transactions (token transfers, cross-chain swaps, bridges, or collateral deposits) originate in the Swiftex web dApp, get securely signed on your mobile device, and get broadcast directly to the blockchain:

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant WebApp as Swiftex Web dApp
    participant Relay as WalletConnect v2 Relay (WSS)
    participant WalletApp as Mobile Wallet App (Swiftex / MetaMask / Trust)
    participant RPC as Blockchain RPC Node (EVM Network)

    User->>WebApp: Initiates Action (Transfer, Swap, or Deposit)
    WebApp->>WebApp: Constructs unsigned tx params (to, data, value, chainId)
    WebApp->>Relay: Sends encrypted eth_sendTransaction via session topic
    Relay-->>WalletApp: Pushes notification & encrypted payload to device
    WalletApp->>User: Displays confirmation prompt (fees, recipient, contract)
    User->>WalletApp: Approves via Biometrics / Passcode
    WalletApp->>WalletApp: Signs transaction with device-secured private key
    WalletApp->>RPC: Broadcasts signed raw transaction directly (eth_sendRawTransaction)
    RPC-->>WalletApp: Emits on-chain Transaction Hash (txHash)
    WalletApp->>Relay: Returns txHash over encrypted session topic
    Relay-->>WebApp: Relays txHash to Swiftex client
    WebApp->>User: Displays pending transaction notification & explorer link
    RPC-->>WebApp: Transaction mined and confirmed on-chain
```

#### How the Transaction Lifecycle Works:

1. **Unsigned Payload Assembly**: Swiftex constructs the exact transaction parameters (`to`, `value`, `data`, `chainId`) in-browser without having access to or needing your private key.
2. **End-to-End Encrypted Relay**: The transaction request is serialized, encrypted using symmetric keys negotiated during pairing, and relayed securely over `wss://relay.walletconnect.com`.
3. **Hardware Enclave Signing**: Your mobile wallet app decrypts the request and prompts you with the full details (gas limits, contract method, amounts) for your explicit biometric/passcode approval.
4. **Direct Wallet-to-Chain Broadcast**: **The wallet app itself broadcasts the signed raw transaction directly to the blockchain RPC node** (`eth_sendRawTransaction`). Swiftex never intercepts or handles your private keys.
5. **Real-Time Receipt & Tracking**: The wallet returns the generated `txHash` back across the encrypted relay to Swiftex, which updates the UI and monitors the transaction until confirmation.

### Stellar Direct SDK Integration

> [!IMPORTANT]  
> **Stellar Horizon Architecture**:  
> Unlike EVM RPC calls which pass through the Swiftex authenticated proxy for security, caching, and rate limiting, **Stellar Horizon operations communicate directly via `@stellar/stellar-sdk`**.
>
> - Uses `StellarSDK.Horizon.Server(config.horizonUrl)` directly in the browser client.
> - Direct querying of account balances, trustlines, recent trades, and SDEX orderbooks.
> - Direct submission of Stellar transactions to official Horizon nodes (`horizon.stellar.org` and `horizon-testnet.stellar.org`).
> - Zero intermediary proxy latency for Stellar operations.

---

## 🎯 Key Features

### 💼 Multi-Chain Portfolio & Asset Management

- **Unified Multi-Chain Balances**: View all holdings across Ethereum, Arbitrum, Polygon, Avalanche, BNB Chain, Base, Optimism, and Stellar in a single dashboard.
- **WalletConnect v2 Standard**: Seamless pairing with 300+ mobile and browser extension wallets.
- **Native & ERC20 Transfers**: Simple, validated transfers across all supported EVM networks.

### 🔄 Decentralized Cross-Chain & Spot Exchange

- **Stellar AMM Swaps**: Execute swaps directly on Stellar's native automated market maker pools.
- **Decentralized Order Book (SDEX)**: Place and settle bids/asks on Stellar's native order books.
- **Trustline Management**: Create, view, and revoke Stellar asset trustlines with one click.
- **EVM ↔ Stellar Cross-Chain Bridge**: Move assets seamlessly across ecosystem boundaries.

### 🏦 Stellar Soroban Yield Vaults (DeFindex)

- **Upgradable Yield Vaults**: Single-asset `sxUSDC` & `sxEURC` vaults on Mainnet and `swUSDC` on Testnet deployed via DeFindex Factory.
- **Automated DeFindex Strategies**: Deposits route directly into DeFindex yield strategy contracts with transparent on-chain governance roles.
- **Live Explorer Verification**: Direct links to StellarExpert for every vault, strategy, factory, and asset contract.

### 📈 Perpetual Derivatives (Aster DEX)

- **Comprehensive Order Suite**: Market, Limit, Stop-Loss, Take-Profit, Chase, and Batch order execution.
- **Agent Wallet Speed**: Zero popup delays on order entry.
- **Advanced Order Controls**: Take-profit, stop-loss, post-only, reduce-only, and chase orders.
- **Multi-Asset Collateral**: Use multiple supported tokens as unified margin collateral.

### 📊 Professional Market Intelligence

- **TradingView Lightweight Charts**: High-speed, responsive price action rendering.
- **Real-Time Depth Visualization**: Live L2 order book updates over low-latency WebSockets.
- **Portfolio P&L Tracking**: Live calculation of margin ratios, maintenance margins, and unrealized profit/loss.

---

## 👤 User Journey

```
┌─────────────────┐       ┌─────────────────┐       ┌─────────────────┐
│ 1. Connect      │  ──►  │ 2. Unified View │  ──►  │ 3. Trade & Swap │
│ Any EVM/Stellar │       │ Aggregate Assets│       │ Spot, Bridge or │
│ Wallet          │       │ Across 8 Chains │       │ Aster Perps     │
└─────────────────┘       └─────────────────┘       └─────────────────┘
```

1. **Connect Wallet**: Click "Connect Wallet" and choose MetaMask, Coinbase Wallet, Trust Wallet, or Stellar wallets (Freighter, Lobstr, xBull).
2. **View Cross-Chain Assets**: Your balances across Ethereum, Arbitrum, Polygon, Avalanche, BNB Chain, Base, Optimism, and Stellar sync in real time.
3. **Choose an Action**:
   - **Spot Swap / Transfer**: Transact natively on any supported EVM chain or Stellar.
   - **Bridge**: Transfer assets across EVM and Stellar networks.
   - **Perps Trading**: Approve your Agent Wallet once, deposit margin, and begin leveraged futures trading with zero popup friction.

---

## 🛠️ Technology Stack

### Core Frontend

- **Framework**: [React 18.3](https://react.dev/)
- **Build Tool**: [Vite 7.1](https://vitejs.dev/)
- **Language**: [TypeScript 5.8](https://www.typescriptlang.org/)
- **Styling**: [Tailwind CSS 4.2](https://tailwindcss.com/) with `@tailwindcss/vite`
- **Routing**: [React Router DOM v7](https://reactrouter.com/)

### Blockchain & Protocols

- **EVM Interaction**: [Ethers.js v6.15](https://docs.ethers.org/v6/)
- **Stellar Network**: [@stellar/stellar-sdk v14.4](https://stellar.org/) (Direct Horizon SDK integration)
- **Multi-Wallet Protocol**: [@walletconnect/universal-provider v2.23](https://walletconnect.com/)
- **Perpetual Derivatives**: [Aster DEX REST & WebSocket APIs](https://www.asterdex.com/)

### State, Charts & Utilities

- **State Management**: [Zustand v5](https://github.com/pmndrs/zustand)
- **Financial Charting**: [TradingView Lightweight Charts v5](https://www.tradingview.com/lightweight-charts/)
- **Big Number Math**: [bignumber.js](https://mikemcl.github.io/bignumber.js/)
- **Icons**: [Lucide React](https://lucide.dev/)

---

## 🚀 Getting Started

### Prerequisites

- **Node.js**: `v20.0.0` or higher (Recommended: `v22+` for full test suite compatibility)
- **npm**: `v10.0.0` or higher
- **Web3 Wallet**: MetaMask, Coinbase Wallet, Rabby, OKX, Rainbow, or Stellar Freighter

### Installation

1. **Clone the repository:**

   ```bash
   git clone https://github.com/SwiftExWallet/swiftexchange-web.git
   cd swiftexchange-web
   ```

2. **Install dependencies:**

   ```bash
   npm install
   ```

3. **Configure Environment Variables:**

   ```bash
   cp .env.example .env
   ```

   Fill in your WalletConnect Project ID and API credentials (see details below).

4. **Run Local Development Server:**
   ```bash
   npm run dev
   ```
   Open your browser at [http://localhost:5173](http://localhost:5173).

### Available Scripts

| Command                 | Action                                                                               |
| :---------------------- | :----------------------------------------------------------------------------------- |
| `npm run dev`           | Launch local Vite development server with hot module replacement                     |
| `npm run build`         | Build optimized production bundle with memory allocation (`max-old-space-size=4096`) |
| `npm run preview`       | Locally preview production build                                                     |
| `npm run lint`          | Run ESLint across code files                                                         |
| `npm run lint:fix`      | Automatically fix ESLint errors                                                      |
| `npm run format`        | Format codebase using Prettier                                                       |
| `npm run test`          | Run Vitest unit & integration test suite                                             |
| `npm run test:ui`       | Run Vitest with visual browser UI                                                    |
| `npm run test:coverage` | Generate test coverage report                                                        |

---

## ⚙️ Environment Configuration

Create a `.env` file in the root directory with the following configuration:

```env
# ==========================================
# WalletConnect Configuration
# ==========================================
# Get your Project ID at: https://cloud.walletconnect.com/
VITE_WALLETCONNECT_PROJECT_ID=your_walletconnect_project_id
VITE_WALLETCONNECT_RELAY_URL=wss://relay.walletconnect.com

# ==========================================
# Development Environment (Proxy & Server)
# Note: Stellar Horizon calls bypass proxy and connect directly via Stellar SDK
# ==========================================
VITE_BASE_SERVER_URL_DEV=https://dev-api.swiftex.exchange
VITE_BASE_PROXY_URL_DEV=https://dev-proxy.swiftex.exchange
VITE_API_DEVICE_AUTH_DEV=your_dev_auth_token

# ==========================================
# Production Environment (Proxy & Server)
# ==========================================
VITE_BASE_SERVER_URL_PROD=https://api.swiftex.exchange
VITE_BASE_PROXY_URL_PROD=https://proxy.swiftex.exchange
VITE_API_DEVICE_AUTH_PROD=your_prod_auth_token

# ==========================================
# Stellar & Soroban Vault Endpoints (Optional Overrides)
# ==========================================
VITE_SOROBAN_RPC_URL=https://soroban-testnet.stellar.org
VITE_HORIZON_URL=https://horizon-testnet.stellar.org
VITE_SOROBAN_MAINNET_RPC_URL=https://mainnet.sorobanrpc.com
VITE_HORIZON_MAINNET_URL=https://horizon.stellar.org
```

---

## 🔐 Security & Risk Model

### Non-Custodial Security Core

- **Client-Side Signatures Only**: Your private keys never leave your wallet software.
- **In-Memory Agent Wallet**: Ephemeral session keys for Aster trading exist only in browser memory and are permanently erased upon closing the session.
- **Strict Permission Boundaries**: Agent keys are cryptographically restricted to order placement and cancellation. They are mathematically incapable of executing withdrawals or balance transfers.
- **Direct Stellar Horizon Communication**: Stellar SDK connects directly to trusted Stellar Horizon servers without intermediate manipulation.

### Best Practices for Traders

- Always verify recipient addresses and chain IDs before approving on-chain transactions.
- Review and revoke session authorizations when trading on shared or public computers.
- Never share your seed phrase or private keys with anyone. Swiftex team members will **never** ask for your credentials.

---

## 📂 Project Directory Structure

```
swiftex-walletexchange/
├── public/                         # Static public assets
├── src/
│   ├── abi/                        # EVM Smart contract ABIs
│   ├── components/                 # Global UI components (modals, navbar, buttons)
│   ├── constants/                  # System constants & network definitions
│   ├── data/                       # Static reference datasets
│   ├── modules/                    # Feature modules
│   │   ├── alchemyPay/             # Fiat on-ramp integration
│   │   ├── commonfeature/          # Cross-module shared components
│   │   ├── evm/                    # EVM chains implementation
│   │   │   ├── components/         # EVM UI components
│   │   │   ├── feature/            # EVM business logic (swap, bridge, transfer)
│   │   │   ├── hook/               # Custom EVM React hooks
│   │   │   ├── service/            # Ethers providers and transaction management
│   │   │   └── utils/              # Multi-chain registry (ETH, ARB, POL, AVAX, BSC, BASE, OP)
│   │   ├── market/                 # Market feed & ticker logic
│   │   ├── perps/                  # Aster Perpetual Trading Module (Live)
│   │   │   ├── adapters/aster/     # Aster API, WebSocket, signers, order engines
│   │   │   ├── components/         # Order books, charts, position tables, margin modals
│   │   │   ├── context/            # Perps trading state context
│   │   │   └── hooks/              # Trade calculation & balance sync hooks
│   │   ├── stellar/                # Stellar chain module (Direct Horizon SDK & Soroban)
│   │   │   ├── components/         # SDEX orderbook, AMM swap interfaces
│   │   │   ├── hook/               # Stellar balance and trade hooks
│   │   │   ├── service/            # Direct StellarSDK.Horizon server interactions
│   │   │   └── vault/              # Soroban Yield Vaults (DeFindex) config, UI & services
│   │   ├── transaction/            # Transaction history & tracker
│   │   └── walletconnect/          # WalletConnect v2 integration & Agent Key manager
│   ├── pages/                      # Application route views (Swap, Trade, Perps, Assets)
│   ├── routes/                     # Router hierarchy
│   ├── service/                    # Base API service & authenticated proxy client
│   ├── store/                      # Zustand state slices
│   ├── test/                       # Unit and integration test suites
│   ├── types/                      # Global TypeScript definitions
│   ├── utils/                      # Helper utilities
│   ├── App.tsx                     # Main layout & provider wrapper
│   ├── index.css                   # Global Tailwind styles
│   └── main.tsx                    # React application entry point
├── LICENSE                         # Apache License, Version 2.0
├── package.json                    # Project configuration & dependencies
├── tsconfig.json                   # TypeScript compiler configuration
└── vite.config.ts                  # Vite bundler configuration
```

---

## 🗺️ Roadmap

- [x] Multi-chain EVM wallet integration via WalletConnect v2 (ETH, ARB, BSC, POL, AVAX, BASE, OP)
- [x] Stellar native asset management, AMM Swaps, and SDEX order books
- [x] Direct Stellar SDK integration bypassing proxy
- [x] Native Mobile Applications live on iOS (App Store) & Android (Google Play)
- [x] Aster Perpetual Trading integration with Ephemeral Agent Wallets
- [x] Cross-margin and isolated-margin trading modes
- [x] Real-time L2 order books and depth feeds over WebSocket
- [x] Stellar Soroban Yield Vaults (DeFindex) on Mainnet & Testnet
- [ ] Multi-Asset collateral expansion for Aster Perps (In Development)

---

## 📄 License

This project is licensed under the **Apache License 2.0** - see the [LICENSE](LICENSE) file for details.

---

## 🆘 Support & Community

Join our growing community of traders and developers:

- **Official Website**: [swiftexchange.io](https://swiftexchange.io)
- **Twitter / X**: [@SwiftEx_Wallet](https://twitter.com/SwiftEx_Wallet)
- **Instagram**: [@swiftexwallet](https://instagram.com/swiftexwallet)
- **Discord Community**: [Join Discord](https://discord.com/invite/TkZrnv97MV)
- **LinkedIn**: [Swiftex Wallet](https://www.linkedin.com/authwall?trk=bf&trkIn)
- **GitHub Issues**: [Report an Issue / Suggest a Feature](https://github.com/SwiftExWallet/swiftexchange-web/issues)

---

<p align="center">
  Built with ❤️ by the <b>Swiftex Team</b> • Empowering sovereign decentralized finance
</p>
