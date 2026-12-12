import { fetchApiResponseFromServer } from '../../../service/apiService';
import type {
  AlchemyQuoteRequest,
  // AlchemyQuoteResponse,
} from '../types/alchemyTypes';

export const fetchAlchemyQuote = async (quoteData: AlchemyQuoteRequest): Promise<any> => {
  try {
    const response = await fetchApiResponseFromServer<any>('/on-off-ramp/quote', 'POST', {
      provider: 'alchemy',
      side: quoteData.side.toLowerCase(),
      crypto: quoteData.crypto,
      network: quoteData.network,
      fiat: quoteData.fiat,
      amount: quoteData.amount,
    });
    if (!response.data) {
      throw new Error('No quote data received from Alchemy Pay');
    }
    const apiResponse = response.data;
    if (apiResponse.success === false) {
      if (apiResponse.data) {
        try {
          const parsedData =
            typeof apiResponse.data === 'string' ? JSON.parse(apiResponse.data) : apiResponse.data;

          if (parsedData.returnMsg) {
            throw new Error(parsedData.returnMsg);
          }
        } catch (parseError) {
          if (parseError instanceof Error && !parseError.message.includes('Unexpected')) {
            throw parseError;
          }
        }
      }
      throw new Error('Quote request failed');
    }

    return apiResponse;
  } catch (error) {
    console.error('Error fetching Alchemy Pay quote:', error);
    throw error;
  }
};

export const validateQuoteRequest = (
  quoteData: AlchemyQuoteRequest
): {
  isValid: boolean;
  errors: string[];
} => {
  const errors: string[] = [];

  if (!quoteData.crypto?.trim()) {
    errors.push('Cryptocurrency is required');
  }

  if (!quoteData.network?.trim()) {
    errors.push('Network is required');
  }

  if (!quoteData.fiat?.trim()) {
    errors.push('Fiat currency is required');
  }

  if (!quoteData.amount?.trim()) {
    errors.push('Amount is required');
  } else {
    const amount = parseFloat(quoteData.amount);
    if (isNaN(amount) || amount <= 0) {
      errors.push('Amount must be a positive number');
    }
  }

  if (!['BUY', 'SELL'].includes(quoteData.side)) {
    errors.push('Side must be either BUY or SELL');
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
};
