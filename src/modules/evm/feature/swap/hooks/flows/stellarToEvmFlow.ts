import {
  type CctpBridgeTransfer,
  submitCctpSourceTx,
  submitCctpStellarSignature,
} from '../../../../../../service/evmToStellarCctpService';
import {
  refreshStellarPreconditions,
  signStellarTransactionOnly,
} from '../../../../../stellar/utils/transactionService';

export interface ExecuteStellarToEvmParams {
  currentTransfer: CctpBridgeTransfer;
  stellarAddress: string;
  evmAddress: string;
  amount: string;
  currentNetwork: 'mainnet' | 'testnet';
  networkPassphrase: string;
  stellarProvider?: any;
  signStellarTx?: (xdr: string) => Promise<string>;
  onMessage?: (msg: string) => void;
  onSuccess?: (transfer: CctpBridgeTransfer) => void;
}

async function signStellarXdr(
  rawXdr: string,
  networkPassphrase: string,
  currentNetwork: 'mainnet' | 'testnet',
  stellarProvider: any,
  signStellarTx?: (xdr: string) => Promise<string>
): Promise<{ signedXdr?: string; txHash?: string }> {
  const xdr = refreshStellarPreconditions(rawXdr, networkPassphrase);

  if (signStellarTx) {
    const result = await signStellarTx(xdr);
    if (result.length === 64 && /^[0-9a-fA-F]+$/.test(result)) {
      return { txHash: result };
    }
    return { signedXdr: result };
  }

  const signedXdr = await signStellarTransactionOnly(
    xdr,
    networkPassphrase,
    stellarProvider,
    currentNetwork
  );
  return { signedXdr };
}

export async function executeStellarToEvmApproval(
  params: ExecuteStellarToEvmParams
): Promise<CctpBridgeTransfer> {
  const {
    currentTransfer,
    currentNetwork,
    networkPassphrase,
    stellarProvider,
    signStellarTx,
    onMessage,
  } = params;

  const rawXdr = currentTransfer.signingRequest?.xdr || currentTransfer.stellarUnsignedXdr;
  if (!rawXdr) throw new Error('Backend did not return Stellar XDR.');

  onMessage?.('Confirm USDC allowance approval in Stellar wallet...');

  const { signedXdr, txHash } = await signStellarXdr(
    rawXdr,
    networkPassphrase,
    currentNetwork,
    stellarProvider,
    signStellarTx
  );

  if (signedXdr) {
    onMessage?.('Submitting Stellar approval to relayer...');
    const updated = await submitCctpStellarSignature(currentTransfer.id, signedXdr);
    return {
      ...updated,
      signingRequest: null,
    };
  }

  return {
    ...currentTransfer,
    status: 'APPROVAL_PENDING',
    approvalTxHash: txHash,
    signingRequest: null,
  };
}

export async function executeStellarToEvmBurn(
  params: ExecuteStellarToEvmParams
): Promise<CctpBridgeTransfer> {
  const {
    currentTransfer,
    currentNetwork,
    networkPassphrase,
    stellarProvider,
    signStellarTx,
    onMessage,
  } = params;

  const rawXdr = currentTransfer.signingRequest?.xdr || currentTransfer.stellarUnsignedXdr;
  if (!rawXdr) throw new Error('Backend did not return Stellar burn XDR.');

  onMessage?.('Confirm & sign USDC burn in Stellar wallet...');

  const { signedXdr, txHash } = await signStellarXdr(
    rawXdr,
    networkPassphrase,
    currentNetwork,
    stellarProvider,
    signStellarTx
  );

  if (signedXdr) {
    onMessage?.('Submitting Stellar burn to relayer...');
    const updated = await submitCctpStellarSignature(currentTransfer.id, signedXdr);
    return {
      ...updated,
      status: updated.status || 'SOURCE_PENDING',
      signingRequest: null,
    };
  }

  onMessage?.('Stellar burn broadcasted! Notifying bridge relayer...');
  let updated: CctpBridgeTransfer;
  try {
    updated = await submitCctpSourceTx(currentTransfer.id, txHash!);
  } catch {
    updated = {
      ...currentTransfer,
      status: 'SOURCE_PENDING',
      sourceTxHash: txHash,
      signingRequest: null,
    };
  }

  return {
    ...updated,
    status: updated.status || 'SOURCE_PENDING',
    sourceTxHash: updated.sourceTxHash || txHash,
    signingRequest: null,
  };
}

export async function rebuildStellarToEvmBurnTransfer(
  params: ExecuteStellarToEvmParams
): Promise<CctpBridgeTransfer> {
  return executeStellarToEvmBurn(params);
}
