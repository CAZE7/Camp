export const INDEXNOW_HOST: string;
export const INDEXNOW_KEY: string;
export const INDEXNOW_KEY_FILE: string;
export const INDEXNOW_ENDPOINT: string;
export const INDEXNOW_KEY_LOCATION: string;

export function urlsFromSitemapXml(xml: string, host?: string): string[];

export type IndexNowPayload = {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
};

export function indexNowPayload(urls: string[], key?: string): IndexNowPayload;

export function postIndexNow(
  payload: IndexNowPayload,
  fetchImpl?: (input: string, init?: RequestInit) => Promise<{ status: number; text: () => Promise<string> }>
): Promise<{ status: number; body: string }>;

export function runIndexNow(
  argv: string[],
  io: {
    log: (message: string) => void;
    fetchImpl?: (
      input: string,
      init?: RequestInit
    ) => Promise<{ status: number; text: () => Promise<string> }>;
    env?: Record<string, string | undefined>;
  }
): Promise<number>;
