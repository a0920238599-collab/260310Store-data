import { OzonCredentials, OzonApiResponse, OzonPostingRequest, OzonPosting } from '../types';

const BASE_URL = 'https://api-seller.ozon.ru';

// Helper to generate mock data (Left for reference or explicit dev testing, but disabled in production flow)
const generateMockPostings = (count: number, clientId: string = 'mock'): OzonPosting[] => {
  // Mock generation logic removed from active path as per request
  return []; 
};

// Internal function to fetch for a single store
const fetchOrdersForStore = async (credentials: OzonCredentials, days: number): Promise<OzonPosting[]> => {
  const toDate = new Date();
  const fromDate = new Date();
  fromDate.setDate(toDate.getDate() - days);

  let allPostings: OzonPosting[] = [];
  let offset = 0;
  // Reduced limit from 1000 to 100 to prevent 'Bad Request' errors due to payload size or timeout
  const limit = 100; 
  let hasNext = true;

  try {
    while (hasNext) {
        const requestBody: OzonPostingRequest = {
            dir: 'DESC',
            filter: {
                since: fromDate.toISOString(),
                to: toDate.toISOString(),
            },
            limit: limit,
            offset: offset,
            with: {
                analytics_data: true,
                barcodes: false,
                financial_data: true,
                translit: true
            }
        };

        const response = await fetch(`${BASE_URL}/v3/posting/fbs/list`, {
            method: 'POST',
            headers: {
                'Client-Id': credentials.clientId,
                'Api-Key': credentials.apiKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestBody),
        });

        if (!response.ok) {
            let errorDetail = "";
            try {
                // Attempt to parse Ozon's detailed error message
                const errorBody = await response.json();
                if (errorBody && errorBody.message) {
                    errorDetail = errorBody.message;
                } else if (errorBody && errorBody.error && errorBody.error.message) {
                    errorDetail = errorBody.error.message;
                } else {
                    errorDetail = JSON.stringify(errorBody);
                }
            } catch (e) {
                errorDetail = await response.text();
            }

            if (response.status === 401 || response.status === 403) {
                 throw new Error(`Client ID 或 API Key 无效 (${errorDetail})`);
            }
            // Include the specific error detail for 400s
            throw new Error(`API Error ${response.status}: ${errorDetail}`);
        }

        const data: OzonApiResponse = await response.json();
        const pagePostings = data.result.postings || [];
        
        // Accumulate results
        allPostings = [...allPostings, ...pagePostings];
        
        hasNext = data.result.has_next;
        offset += limit;

        if (offset > 10000) break; // Safety limit per store
    }
    
    // Tag the orders with the clientId so we know which store they belong to
    return allPostings.map(p => ({ ...p, clientId: credentials.clientId }));

  } catch (error) {
    console.error(`Failed to fetch for store ${credentials.clientId}:`, error);
    
    const errorMessage = error instanceof Error ? error.message : "连接失败";
    // Alert the user about the error, as requested
    alert(`店铺 [${credentials.clientId}] 数据获取失败: ${errorMessage}。请检查凭证是否正确。`);

    // Return empty array instead of mock data
    return [];
  }
};

// Public aggregated fetch function
export const fetchAggregatedOrders = async (credentialsList: OzonCredentials[], days: number = 15): Promise<OzonPosting[]> => {
  if (!credentialsList || credentialsList.length === 0) return [];

  const promises = credentialsList.map(cred => fetchOrdersForStore(cred, days));
  
  // Wait for all requests to finish (success or handled failure)
  const results = await Promise.all(promises);
  
  // Flatten the array of arrays
  const aggregated = results.flat();
  
  // Sort combined results by date descending
  return aggregated.sort((a, b) => new Date(b.in_process_at).getTime() - new Date(a.in_process_at).getTime());
};

// Deprecated single fetch (kept for compatibility or mapped to aggregated)
export const fetchOrders = async (credentials: OzonCredentials, days: number = 15): Promise<OzonPosting[]> => {
    return fetchAggregatedOrders([credentials], days);
};

export const fetchPackageLabel = async (credentialsList: OzonCredentials[], postingNumbers: string[], targetClientId?: string): Promise<Blob> => {
    // If we know the target Client ID (from the order tag), find the specific credential
    const cred = credentialsList.find(c => c.clientId === targetClientId) || credentialsList[0];

    try {
        const response = await fetch(`${BASE_URL}/v2/posting/fbs/package-label`, {
            method: 'POST',
            headers: {
                'Client-Id': cred.clientId,
                'Api-Key': cred.apiKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ posting_number: postingNumbers }),
        });

        if (!response.ok) {
            let errorDetail = "";
            try {
                const errorBody = await response.json();
                errorDetail = errorBody.message || JSON.stringify(errorBody);
            } catch (e) {
                 errorDetail = response.statusText;
            }
            throw new Error(`Failed to fetch labels: ${response.status} ${errorDetail}`);
        }

        return await response.blob();
    } catch (error) {
        console.error("Label fetch failed:", error);
        // Do NOT generate mock label, let the caller handle the error.
        throw error;
    }
};

// New function to fetch product images using the correct v2 endpoint with batching
export const fetchProductImages = async (credentialsList: OzonCredentials[], orders: OzonPosting[]): Promise<Record<number, string>> => {
    const imagesMap: Record<number, string> = {};
    const storeGroups: Record<string, Set<number>> = {};

    // 1. Group Product SKUs by ClientID to use the correct API Key
    orders.forEach(order => {
        const cid = order.clientId;
        if (!cid) return;
        if (!storeGroups[cid]) storeGroups[cid] = new Set();
        order.products.forEach(p => {
            // 'sku' in the posting list response is the Ozon Product ID
            if (p.sku) storeGroups[cid].add(p.sku);
        });
    });

    // 2. Fetch for each store
    const promises = Object.entries(storeGroups).map(async ([clientId, skus]) => {
        const cred = credentialsList.find(c => c.clientId === clientId);
        if (!cred) return;

        const skuArray = Array.from(skus);
        
        // 3. Batch requests (Limit 100 per request)
        // v2/product/info/list allows max 1000, but v2/product/pictures/info allows less. 
        // We use 100 to be safe and consistent with user feedback.
        for (let i = 0; i < skuArray.length; i += 100) {
            const chunk = skuArray.slice(i, i + 100);
            try {
                // Using v2/product/info/list is robust for getting details including images
                const response = await fetch(`${BASE_URL}/v2/product/info/list`, {
                     method: 'POST',
                     headers: {
                        'Client-Id': cred.clientId,
                        'Api-Key': cred.apiKey,
                        'Content-Type': 'application/json',
                     },
                     body: JSON.stringify({ product_id: chunk }) 
                });

                if(response.ok) {
                    const data = await response.json();
                    if (data.result && data.result.items) {
                        data.result.items.forEach((item: any) => {
                            // Extract primary image or fallback to the first available image
                            const img = item.primary_image || (item.images && item.images[0]);
                            if (img && item.id) {
                                imagesMap[item.id] = img;
                            }
                        });
                    }
                } else {
                    console.warn(`Image fetch failed for store ${clientId} chunk ${i}`, response.status);
                }
            } catch (e) {
                console.error("Image fetch network error", e);
            }
        }
    });

    await Promise.all(promises);
    return imagesMap;
};

// Webhook Configuration Methods
export const fetchSellerEmail = async (credential: OzonCredentials): Promise<string | null> => {
    try {
        // Try v1/supplier/info first
        const response = await fetch(`${BASE_URL}/v1/supplier/info`, {
            method: 'POST',
            headers: {
                'Client-Id': credential.clientId,
                'Api-Key': credential.apiKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({}),
        });
        
        if (response.ok) {
            const data = await response.json();
            return data.result?.email || null;
        }
        return null;
    } catch (e) {
        console.error(`Failed to fetch email for ${credential.clientId}`, e);
        return null;
    }
}

export const getWebhookConfig = async (credential: OzonCredentials): Promise<string> => {
    try {
        const response = await fetch(`${BASE_URL}/v1/push-client/get`, {
            method: 'POST',
            headers: {
                'Client-Id': credential.clientId,
                'Api-Key': credential.apiKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({}), 
        });
        if (!response.ok) {
             const err = await response.json();
             // Ignore 404 or empty if not set
             console.log("Webhook get info:", err);
             return '';
        }
        const data = await response.json();
        return data.result?.url || '';
    } catch (e) {
        console.error("Failed to get webhook", e);
        return '';
    }
}

export const setWebhookConfig = async (credential: OzonCredentials, url: string): Promise<void> => {
    // Default events to subscribe to for a seller tool
    const events = [
        "POSTING_NEW_FBS", 
        "POSTING_CANCELED_FBS", 
        "POSTING_STATE_CHANGED_FBS",
        "POSTING_STOCKS_UPDATE_FBS",
        "PING"
    ];

    const response = await fetch(`${BASE_URL}/v1/push-client/set`, {
        method: 'POST',
        headers: {
            'Client-Id': credential.clientId,
            'Api-Key': credential.apiKey,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            url: url,
            events: events
        }),
    });

    if (!response.ok) {
        const err = await response.json();
        throw new Error(err.message || err.error?.message || "配置失败");
    }
}