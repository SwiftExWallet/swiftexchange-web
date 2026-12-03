const NOISE_STRINGS = ['payload=', 'jsonrpc', 'UNKNOWN_ERROR', 'version='];

export function extractCleanMessage(rawMsg: string): string {
  if (!rawMsg) return '';

  const trimmed = rawMsg.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      const innerMsg =
        parsed?.message ||
        parsed?.error?.message ||
        (typeof parsed?.error === 'string' ? parsed.error : null) ||
        parsed?.reason ||
        parsed?.details ||
        parsed?.description;
      if (innerMsg && typeof innerMsg === 'string') {
        return extractCleanMessage(innerMsg);
      }
    } catch (err) {
      console.error('Error parsing message:', err);
    }
  }

  // Check if string contains an embedded JSON object { ... }
  const jsonMatch = trimmed.match(/(\{[\s\S]*\})/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1]);
      const innerMsg =
        parsed?.message ||
        parsed?.error?.message ||
        (typeof parsed?.error === 'string' ? parsed.error : null) ||
        parsed?.reason ||
        parsed?.details ||
        parsed?.description;
      if (innerMsg && typeof innerMsg === 'string') {
        return extractCleanMessage(innerMsg);
      }
    } catch {
      // Not valid JSON, proceed with pattern matchers
    }
  }

  const nestedBodyMatch = rawMsg.match(/body=\\?"(\{.*?\})"(?:\\|,|\s|$)/s);
  if (nestedBodyMatch?.[1]) {
    try {
      const unescaped = nestedBodyMatch[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      const parsed = JSON.parse(unescaped);
      const innerMsg =
        parsed?.error?.message || parsed?.message || parsed?.reason || parsed?.details;
      if (innerMsg) return innerMsg;
    } catch (err) {
      console.log(err);
    }
  }

  if (rawMsg.includes('body="') || rawMsg.includes('body=\\"')) {
    const bodyMatch = rawMsg.match(/body=["']?\\?(\{.*?\})\\?["']/);
    if (bodyMatch?.[1]) {
      try {
        const unescaped = bodyMatch[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
        const parsed = JSON.parse(unescaped);
        const innerMsg =
          parsed?.error?.message || parsed?.message || parsed?.reason || parsed?.details;
        if (innerMsg) return innerMsg;
      } catch (err) {
        console.error('Error parsing message:', err);
      }
    }
  }

  const messagePatterns = [
    /["']message["']\s*:\s*["']([^"']+)["']/i,
    /\\*["']message\\*["']\s*:\s*\\*["']([^\\"']+(?:\\.[^\\"']*)*)\\*["']/i,
    /["']description["']\s*:\s*["']([^"']+)["']/i,
    /\\*["']description\\*["']\s*:\s*\\*["']([^\\"']+(?:\\.[^\\"']*)*)\\*["']/i,
    /["']reason["']\s*:\s*["']([^"']+)["']/i,
    /\\*["']reason\\*["']\s*:\s*\\*["']([^\\"']+(?:\\.[^\\"']*)*)\\*["']/i,
    /["']details["']\s*:\s*["']([^"']+)["']/i,
    /\\*["']details\\*["']\s*:\s*\\*["']([^\\"']+(?:\\.[^\\"']*)*)\\*["']/i,
  ];
  for (const pattern of messagePatterns) {
    const match = rawMsg.match(pattern);
    if (match?.[1]) {
      return match[1].replace(/\\+/g, '').replace(/"/g, '').trim();
    }
  }

  // 3. Fallback: standard `error=\s*(\{[^}]+\})` parsing
  try {
    const match = rawMsg.match(/error=\s*(\{[^}]+\})/);
    if (match?.[1]) {
      const parsed = JSON.parse(match[1]);
      const inner = parsed?.message || parsed?.error?.message || parsed?.reason;
      if (inner && typeof inner === 'string') {
        return inner;
      }
    }
  } catch (err) {
    console.error('Error parsing message:', err);
  }

  return rawMsg;
}

function isNoisy(str: string): boolean {
  const LONG_HEX_PATTERN = /\b0x[0-9a-fA-F]{65,}\b/;
  if (LONG_HEX_PATTERN.test(str)) return true;

  return NOISE_STRINGS.some(n => str.includes(n));
}

export function translateErrorMessage(message: string): string {
  if (/^USER_REJECTED$|^ACTION_REJECTED$|^4001$/.test(message.trim())) {
    return 'User cancelled the transaction';
  }

  // -32002: A signing request is already pending in the connected wallet
  if (
    message.includes('-32002') ||
    /signing request is already in progress/i.test(message) ||
    /already pending/i.test(message)
  ) {
    return 'WALLET_PENDING';
  }

  const processedMessage = message
    .replace(/^could not coalesce error/i, '')
    .replace(/^\s*\(/, '')
    .replace(/\)\s*$/, '')
    .replace(/^API error: Bad Request - /i, '')
    .replace(/^API error: /i, '')
    .replace(/^Error: /i, '')
    .replace(/^Token approval failed: /i, '')
    .replace(/^ethers-user-denied: /i, '')
    .replace(/^Soroswap \/[a-zA-Z0-9_-]+ failed:\s*/i, '')
    .replace(/^Soroswap failed:\s*/i, '')
    .replace(' [object Object]', '')
    .replace(/^"|"$/g, '')
    .trim();

  if (isNoisy(processedMessage)) {
    return '';
  }

  const lower = processedMessage.toLowerCase();

  if (lower.includes('balance is empty') || lower.includes('insufficient')) {
    if (lower.includes('fee')) {
      if (
        lower.includes('required') ||
        lower.includes('current') ||
        lower.includes('need') ||
        lower.includes('have')
      ) {
        return processedMessage;
      }
      return 'Insufficient native tokens for gas fees.';
    }
    return processedMessage;
  }

  if (
    lower.includes('insufficient funds') ||
    lower.includes('insufficient eth balance') ||
    lower.includes('insufficient eth for gas fees') ||
    lower.includes('insufficient balance')
  ) {
    if (lower.includes('need') || lower.includes('have') || lower.includes('required')) {
      return processedMessage;
    }
    return 'Insufficient native tokens to cover network gas fees.';
  }

  if (
    lower.includes('cannot estimate gas') ||
    lower.includes('gas estimation failed') ||
    lower.includes('unpredictable_gas_limit')
  ) {
    if (lower.includes('gas required exceeds allowance')) {
      return 'The transaction is likely to fail. This often happens if you have insufficient token balance for the transfer or the contract execution reverted.';
    }
    return 'Transaction gas estimation failed. This usually happens if the transaction will fail on-chain. Please check your balance or parameters.';
  }

  if (lower.includes('execution reverted')) {
    const revertMatch = processedMessage.match(/execution reverted:?\s*([^"(]+)/i);
    if (revertMatch?.[1]?.trim()) {
      return `Transaction failed: ${revertMatch[1].trim()}`;
    }
  }

  if (
    lower.includes('gas price below minimum') ||
    lower.includes('intrinsic gas') ||
    lower.includes('max fee') ||
    lower.includes('tip cap') ||
    lower.includes('below minimum')
  ) {
    return 'Transaction gas price is too low. The network is busy, please try again or check your wallet gas settings.';
  }

  if (lower.includes('nonce too low') || lower.includes('nonce')) {
    return 'Account nonce out of sync. Please retry';
  }
  if (lower.includes('replacement transaction underpriced') || lower.includes('underpriced')) {
    return 'Pending tx with lower fee. Please retry';
  }

  if (
    processedMessage.includes('http://') ||
    processedMessage.includes('https://') ||
    lower.includes('rpc error')
  ) {
    const revertMatch = processedMessage.match(/execution reverted:?\s*([^"(]+)/i);
    if (revertMatch?.[1]?.trim()) {
      return `Transaction failed: ${revertMatch[1].trim()}`;
    }
    return 'Network provider error. Please retry';
  }

  if (
    lower.includes('tx_bad_seq') ||
    lower.includes('sequence_mismatch') ||
    lower.includes('bad sequence')
  ) {
    return 'Tx sequence mismatch. Please retry';
  }

  // Stellar / Soroban Specifics
  if (lower.includes('resulting balance is not within the allowed range')) {
    return 'Insufficient XLM balance. You need more XLM to cover the network reserve and transaction fees.';
  }

  if (lower.includes('error(contract, #10)') || lower.includes('error(contract,#10)')) {
    if (lower.includes('transfer')) {
      return 'Transfer failed: The contract could not complete the transfer. This is usually due to insufficient balance or trustline issues.';
    }
    return 'Contract execution failed. Please ensure you have enough XLM for fees and the minimum reserve.';
  }

  if (lower.includes('tx_insufficient_balance') || lower.includes('op_underfunded')) {
    return 'Insufficient balance to cover transaction fees and minimum reserve.';
  }

  if (lower.includes('tx_bad_auth') || lower.includes('op_bad_auth')) {
    return 'Tx signing failed. Please check wallet';
  }

  if (lower.includes('tx_insufficient_fee') || lower.includes('insufficient funds for gas')) {
    return 'Insufficient native token balance to cover gas fees.';
  }

  if (
    lower.includes('op_no_trust') ||
    lower.includes('does not have a trustline') ||
    (lower.includes('trustline') &&
      (lower.includes('asset') || lower.includes('destination') || lower.includes('recipient')))
  ) {
    return 'Destination Stellar address is not activated or missing a trustline for this asset. Please fund your wallet with XLM and add the trustline.';
  }

  if (
    lower.includes('op_src_not_found') ||
    lower.includes('horizon-errors/not_found') ||
    lower.includes('resource missing') ||
    (lower.includes('stellar') && lower.includes('not found')) ||
    lower.includes('account not found')
  ) {
    return 'Stellar account is not activated. Please send at least 1 XLM to your address to activate it on the Stellar network.';
  }

  if (lower.includes('op_limit_exceeded')) {
    return 'The amount exceeds your trustline limit. Increase the limit in your wallet.';
  }

  if (lower.includes('simulation failed')) {
    if (lower.includes('hosterror')) {
      return 'Transaction simulation failed. This is typically caused by insufficient XLM for fees or missing account reserves.';
    }
    return 'Bridge simulation failed. Please check your Stellar account balance and try again.';
  }

  if (
    lower.includes('user declined') ||
    lower.includes('user rejected') ||
    lower.includes('dismissed')
  ) {
    return 'User cancelled the transaction';
  }

  if (
    lower.includes('cannot read properties') ||
    lower.includes('is not a function') ||
    lower.includes('is not defined') ||
    lower.includes('typeerror')
  ) {
    return 'Wallet provider error. Please reconnect your wallet and try again.';
  }

  return processedMessage;
}

export function parseWalletError(error: unknown): string {
  console.error('[parseWalletError]', error);

  if (!error) return 'Something went wrong. Please try again.';

  let rawMsg = '';
  let errCode: any = null;

  if (typeof error === 'string') {
    rawMsg = error;
  } else if (typeof error === 'object') {
    const errObj = error as any;
    errCode =
      errObj.code || errObj.error?.code || errObj.info?.error?.code || errObj.originalError?.code;
    rawMsg =
      errObj.message ||
      errObj.msg ||
      errObj.originalError?.message ||
      errObj.reason ||
      errObj.error?.message ||
      errObj.data?.message ||
      errObj.details ||
      errObj.description ||
      (errObj.error && typeof errObj.error === 'string' ? errObj.error : '') ||
      String(error);
  } else {
    rawMsg = String(error);
  }

  const hasNestedRpcError =
    /processing response error|jsonrpc|error=|execution reverted|gas price/i.test(rawMsg);
  const isProviderError =
    errCode === 'PROVIDER_BAD_RESPONSE' ||
    /provider rejected/i.test(rawMsg) ||
    /provider bad response/i.test(rawMsg);

  if (
    !isProviderError &&
    !hasNestedRpcError &&
    (errCode === 4001 ||
      /user rejected|user cancelled|user declined|user denied|rejected by user|cancelled by user|transaction rejected|request rejected|disapproved|connection rejected/i.test(
        rawMsg
      ))
  ) {
    return 'User cancelled the transaction';
  }

  const message = extractCleanMessage(rawMsg);

  if (message.length > 0 && message !== '[object Object]') {
    if (/walletconnect|wallet-connect|connector/i.test(message)) {
      const cleanWc = message
        .replace(/^walletconnect:?/i, '')
        .replace(/^connector:?/i, '')
        .trim();
      if (cleanWc) return cleanWc;
    }

    const translated = translateErrorMessage(message);
    if (translated) {
      return translated;
    }
    if (!isNoisy(message)) {
      return message;
    }
  }

  return 'Something went wrong. Please try again.';
}

function stripProviderNames(msg: string): string {
  return msg
    .replace(/\b1inch\b/gi, '')
    .replace(/\bNEAR\s+Intents?\b/gi, '')
    .replace(/\bFusion\s*Plus\b/gi, '')
    .replace(/\bFusion\b/gi, '')
    .replace(/\bUniswap\b/gi, '')
    .replace(/\bSoroswap\b/gi, '')
    .replace(/\bAquarius\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Standard user-facing error mapper for swap quotes & execution.
 * Ensures internal provider names are NEVER shown in UI.
 */
export function mapSwapError(error: any): string {
  if (!error) return 'Swap failed. Please try again.';

  const statusCode =
    error?.status ||
    error?.statusCode ||
    error?.response?.status ||
    error?.response?.statusCode ||
    error?.code;

  const rawStr =
    typeof error === 'string'
      ? error
      : error?.message || error?.error?.message || error?.description || JSON.stringify(error);

  const clean = extractCleanMessage(rawStr);
  const lower = clean.toLowerCase();

  // 1. 401 Session expired
  if (
    statusCode === 401 ||
    statusCode === '401' ||
    /\b401\b/.test(lower) ||
    lower.includes('unauthorized') ||
    lower.includes('session expired') ||
    lower.includes('token expired') ||
    lower.includes('jwt expired')
  ) {
    return 'Session expired. Reconnect your wallet';
  }

  // 2. Testnet unsupported (check before generic unsupported)
  if (
    (lower.includes('testnet') &&
      (lower.includes('not supported') ||
        lower.includes('unsupported') ||
        lower.includes('mainnet') ||
        lower.includes('only available'))) ||
    lower.includes('only available on mainnet') ||
    lower.includes('not available on testnet')
  ) {
    return 'Not available on testnet';
  }

  // 3. 5xx / Network / Timeout / Service Unavailable
  if (
    (typeof statusCode === 'number' && statusCode >= 500 && statusCode < 600) ||
    /\b50[0-4]\b/.test(lower) ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('etimedout') ||
    lower.includes('gateway timeout') ||
    lower.includes('bad gateway') ||
    lower.includes('service unavailable') ||
    lower.includes('network error') ||
    lower.includes('failed to fetch') ||
    lower.includes('network provider error')
  ) {
    return 'Service unavailable. Try again';
  }

  // 4. No liquidity / No route
  if (
    lower.includes('insufficient liquidity') ||
    lower.includes('no liquidity') ||
    lower.includes('no route') ||
    lower.includes('no swap route') ||
    lower.includes('no pool') ||
    lower.includes('cannot find route') ||
    lower.includes('route not found') ||
    lower.includes('liquidity pool not found')
  ) {
    return 'No route found for this amount';
  }

  // 5. Unsupported pair
  if (
    lower.includes('pair not supported') ||
    lower.includes('unsupported pair') ||
    lower.includes('route unsupported') ||
    lower.includes('unsupported route') ||
    lower.includes('token not supported') ||
    lower.includes('asset not supported') ||
    lower.includes('chain not supported') ||
    lower.includes('pair not available') ||
    lower.includes("pair isn't available")
  ) {
    return "This pair isn't available yet";
  }

  // For other errors, translate and strip any provider names
  const translated = translateErrorMessage(clean);
  const stripped = stripProviderNames(translated || clean);
  return stripped || 'Swap failed. Please try again.';
}

export function parseSwapError(error: any): string {
  // First run through mapSwapError to capture standard mappings
  const mapped = mapSwapError(error);
  if (
    mapped === 'Session expired. Reconnect your wallet' ||
    mapped === 'Service unavailable. Try again' ||
    mapped === 'Not available on testnet' ||
    mapped === 'No route found for this amount' ||
    mapped === "This pair isn't available yet"
  ) {
    return mapped;
  }
  console.error('[SwapError]', error);
  const rawMsg: string = error?.message || error?.originalError?.message || '';
  const errCode =
    error?.code || error?.error?.code || error?.info?.error?.code || error?.originalError?.code;

  // -32002: Wallet already has a pending request popup open
  if (
    errCode === -32002 ||
    /signing request is already in progress/i.test(rawMsg) ||
    /already pending/i.test(rawMsg)
  ) {
    return 'WALLET_PENDING';
  }

  const isProviderError =
    errCode === 'PROVIDER_BAD_RESPONSE' ||
    /provider rejected/i.test(rawMsg) ||
    /provider bad response/i.test(rawMsg);

  const isWalletOrConnectError =
    !isProviderError &&
    (errCode === 4001 ||
      errCode === -32603 ||
      /user rejected|user cancelled|user declined|user denied|rejected by user|cancelled by user|transaction rejected|request rejected|disapproved|connection rejected|walletconnect|wallet-connect|connector/i.test(
        rawMsg
      ) ||
      /user rejected|user cancelled|user declined|user denied|rejected by user|cancelled by user|transaction rejected|request rejected|disapproved|connection rejected|walletconnect|wallet-connect|connector/i.test(
        String(error)
      ));

  if (
    isWalletOrConnectError ||
    (rawMsg &&
      (rawMsg.includes('error=') ||
        rawMsg.includes('UNKNOWN_ERROR') ||
        rawMsg.includes('payload=') ||
        rawMsg.includes('jsonrpc') ||
        rawMsg.includes('processing response error')))
  ) {
    return parseWalletError(error);
  }

  let message = '';
  const data = error?.response?.data || error?.data || error;
  const innerData = data?.data || data;

  if (
    innerData?.diagnosisMessages &&
    Array.isArray(innerData.diagnosisMessages) &&
    innerData.diagnosisMessages.length > 0
  ) {
    return String(innerData.diagnosisMessages[0]);
  }

  if (Array.isArray(innerData) && innerData.length > 0) {
    const firstErrorItem = innerData.find(
      (item: any) => item.ok === false || item.error || item.message
    );
    if (firstErrorItem) {
      message = String(firstErrorItem.error || firstErrorItem.message || 'Unknown swap error');
    } else if (innerData[0]?.error) {
      message = String(innerData[0].error);
    } else if (innerData[0]?.message) {
      message = String(innerData[0].message);
    }
  }

  if (
    !message &&
    typeof innerData === 'object' &&
    innerData !== null &&
    !(innerData instanceof Error)
  ) {
    if (innerData.message) {
      message = innerData.message;
    } else if (innerData.error && typeof innerData.error === 'string') {
      message = innerData.error;
    } else if (innerData.info?.error?.message) {
      message = innerData.info.error.message;
    } else if (innerData.error?.message) {
      message = innerData.error.message;
    } else if (innerData.description) {
      message = innerData.description;
    }
  }

  if (!message && error !== null) {
    if (typeof error === 'object' && error.message) {
      message = error.message;
      if (message.includes('{"') || message.includes('error=')) {
        try {
          let jsonToParse = '';
          if (message.includes('error=')) {
            const match = message.match(/error=({.*})/);
            if (match) {
              jsonToParse = match[1];
              let braces = 0;
              for (let i = 0; i < jsonToParse.length; i++) {
                if (jsonToParse[i] === '{') braces++;
                if (jsonToParse[i] === '}') braces--;
                if (braces === 0) {
                  jsonToParse = jsonToParse.substring(0, i + 1);
                  break;
                }
              }
            }
          } else {
            const match = message.match(/(\{[\s\S]*\})/);
            if (match) jsonToParse = match[1];
          }
          if (jsonToParse) {
            const parsed = JSON.parse(jsonToParse);
            const deepError = parsed.error || parsed;
            let body = deepError.body;
            if (typeof body === 'string') {
              try {
                body = JSON.parse(body);
              } catch (err) {
                console.error('Error parsing message:', err);
              }
            }
            if (body?.error?.message) message = body.error.message;
            else if (deepError.message) message = deepError.message;
            else if (parsed.message) message = parsed.message;
            else if (parsed.reason) message = parsed.reason;
            else if (deepError.description) message = deepError.description;
          }
        } catch (err) {
          console.error('Error parsing message:', err);
        }
      }
    } else {
      try {
        const parsed = JSON.parse(error.toString());
        if (parsed.message) message = parsed.message;
        else if (Array.isArray(parsed) && parsed.length > 0) {
          const errItem = parsed.find((i: any) => i.error || i.message);
          if (errItem) message = String(errItem.error || errItem.message);
        }
      } catch {
        message = error.toString();
      }
    }
  }

  if (!message) {
    message = error ? String(error) : 'Swap failed. Please try again.';
  }

  message = extractCleanMessage(message);

  const translated = translateErrorMessage(message);
  return translated || 'Swap failed. Please try again.';
}
