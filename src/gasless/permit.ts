import { ethers } from 'ethers';

import type { Eip1193Provider } from './types';

const EIP2612_ABI = [
  'function DOMAIN_SEPARATOR() view returns (bytes32)',
  'function nonces(address owner) view returns (uint256)',
  'function name() view returns (string)',
  'function version() view returns (string)',
];

/**
 * Checks whether an ERC-20 token implements EIP-2612 `permit`
 * (exposes `DOMAIN_SEPARATOR()` and `nonces(address)`).
 */
export async function supportsEip2612Permit(
  tokenAddress: string,
  ownerAddress: string,
  provider: Eip1193Provider
): Promise<boolean> {
  if (
    !tokenAddress ||
    tokenAddress.toLowerCase() === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'
  ) {
    return false;
  }

  try {
    const ethersProvider = new ethers.BrowserProvider(provider as ethers.Eip1193Provider);
    const contract = new ethers.Contract(tokenAddress, EIP2612_ABI, ethersProvider);
    const [domainSep, nonce] = await Promise.all([
      contract.DOMAIN_SEPARATOR(),
      contract.nonces(ownerAddress),
    ]);
    return typeof domainSep === 'string' && domainSep.startsWith('0x') && nonce !== undefined;
  } catch {
    return false;
  }
}

/**
 * Builds an EIP-712 Permit typed data payload for EIP-2612 tokens.
 */
export async function buildEip2612PermitTypedData(params: {
  tokenAddress: string;
  owner: string;
  spender: string;
  value: string;
  deadline: number;
  chainId: number;
  provider: Eip1193Provider;
}): Promise<{
  domain: Record<string, unknown>;
  types: Record<string, Array<{ name: string; type: string }>>;
  primaryType: 'Permit';
  message: Record<string, unknown>;
}> {
  const ethersProvider = new ethers.BrowserProvider(params.provider as ethers.Eip1193Provider);
  const contract = new ethers.Contract(params.tokenAddress, EIP2612_ABI, ethersProvider);

  const [name, nonce, version] = await Promise.all([
    contract.name().catch(() => 'Token'),
    contract.nonces(params.owner),
    contract.version().catch(() => '1'),
  ]);

  return {
    domain: {
      name,
      version,
      chainId: params.chainId,
      verifyingContract: params.tokenAddress,
    },
    types: {
      Permit: [
        { name: 'owner', type: 'address' },
        { name: 'spender', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' },
        { name: 'deadline', type: 'uint256' },
      ],
    },
    primaryType: 'Permit',
    message: {
      owner: params.owner,
      spender: params.spender,
      value: params.value,
      nonce: nonce.toString(),
      deadline: params.deadline,
    },
  };
}
