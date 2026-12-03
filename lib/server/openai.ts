import "server-only";
import OpenAI from "openai";
import { serverConfig } from "./config";

let client: OpenAI | null = null;
let clientKey = "";

/** OpenAI client for the given key (cached; rebuilt when the key changes). */
export function getOpenAI(apiKey: string): OpenAI {
  if (!client || clientKey !== apiKey) {
    client = new OpenAI({ apiKey, baseURL: serverConfig.baseURL, timeout: serverConfig.timeoutMs, maxRetries: 2 });
    clientKey = apiKey;
  }
  return client;
}

/** A throwaway client, e.g. for verifying a key before saving it. */
export function createOpenAI(apiKey: string, opts: { timeout?: number } = {}): OpenAI {
  return new OpenAI({ apiKey, baseURL: serverConfig.baseURL, timeout: opts.timeout ?? 20_000, maxRetries: 0 });
}

/** Models that reject sampling parameters such as `temperature`. */
export function isReasoningModel(model: string): boolean {
  return /^(o\d|gpt-([5-9]|\d{2}))/i.test(model) && !/chat-latest/i.test(model);
}
