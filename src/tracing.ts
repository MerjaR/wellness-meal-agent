import { Langfuse } from "langfuse";

// If LANGFUSE_* env vars are unset, the client still constructs but calls
// become no-ops server-side rather than throwing — safe to leave tracing
// optional for anyone running this without a Langfuse account.
export const langfuse = new Langfuse({
  secretKey: process.env.LANGFUSE_SECRET_KEY,
  publicKey: process.env.LANGFUSE_PUBLIC_KEY,
  baseUrl: process.env.LANGFUSE_BASE_URL || undefined,
});

export const tracingEnabled = Boolean(
  process.env.LANGFUSE_SECRET_KEY && process.env.LANGFUSE_PUBLIC_KEY,
);
