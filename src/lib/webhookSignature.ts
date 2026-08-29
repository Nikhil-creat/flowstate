/**
 * FlowState — Webhook Signature Verification
 * ----------------------------------------------------------------------------
 * Every workflow gets a per-workflow `webhookSigningSecret` (see
 * prisma/schema.prisma). Inbound webhook calls are expected to include an
 * `X-FlowState-Signature` header computed as:
 *
 *   HMAC_SHA256(secret, `${timestamp}.${rawBody}`) -> hex digest
 *
 * sent alongside `X-FlowState-Timestamp`. Verifying both together (rather
 * than the body alone) prevents replay attacks: a captured request can't be
 * re-sent after `toleranceSeconds` has elapsed even though the signature
 * itself would still check out.
 *
 * Usage (Express):
 *
 *   app.post(
 *     "/webhooks/:workflowId",
 *     express.raw({ type: "*/ *" }),
 *     verifyWebhookSignature,
 *     webhookHandler
 *   );
 */

import crypto from "crypto";
import type { Request, Response, NextFunction } from "express";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const SIGNATURE_HEADER = "x-flowstate-signature";
const TIMESTAMP_HEADER = "x-flowstate-timestamp";
const DEFAULT_TOLERANCE_SECONDS = 300; // 5 minutes

export function computeSignature(
  secret: string,
  timestamp: string,
  rawBody: string
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
}

/**
 * Constant-time comparison to avoid leaking timing information about how
 * many leading bytes of the signature matched.
 */
function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface VerifyWebhookOptions {
  toleranceSeconds?: number;
}

/**
 * Express middleware. Expects `req.params.workflowId` to identify which
 * workflow's signing secret to check against, and `req.body` to be the raw
 * (un-parsed) request buffer — signature verification must happen before
 * JSON parsing, since re-serializing a parsed body will not byte-for-byte
 * match what the sender actually signed.
 */
export function verifyWebhookSignature(options: VerifyWebhookOptions = {}) {
  const toleranceSeconds = options.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;

  return async function middleware(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    try {
      const workflowId = req.params.workflowId;
      const signature = req.header(SIGNATURE_HEADER);
      const timestamp = req.header(TIMESTAMP_HEADER);

      if (!signature || !timestamp) {
        return res.status(401).json({
          error: "Missing signature headers",
        });
      }

      const timestampSeconds = Number(timestamp);
      if (!Number.isFinite(timestampSeconds)) {
        return res.status(401).json({ error: "Invalid timestamp header" });
      }

      const ageSeconds = Math.abs(Date.now() / 1000 - timestampSeconds);
      if (ageSeconds > toleranceSeconds) {
        return res.status(401).json({
          error: "Webhook timestamp outside tolerance window — possible replay",
        });
      }

      const workflow = await prisma.workflow.findUnique({
        where: { id: workflowId },
        select: { webhookSigningSecret: true, isActive: true },
      });

      if (!workflow) {
        return res.status(404).json({ error: "Workflow not found" });
      }
      if (!workflow.isActive) {
        return res.status(423).json({ error: "Workflow is not active" });
      }

      const rawBody = Buffer.isBuffer(req.body)
        ? req.body.toString("utf8")
        : JSON.stringify(req.body ?? {});

      const expectedSignature = computeSignature(
        workflow.webhookSigningSecret,
        timestamp,
        rawBody
      );

      if (!safeCompare(signature, expectedSignature)) {
        return res.status(401).json({ error: "Signature verification failed" });
      }

      // Re-attach the parsed JSON body for downstream handlers now that
      // verification against the raw bytes has succeeded.
      req.body = rawBody.length > 0 ? JSON.parse(rawBody) : {};
      next();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      res.status(400).json({ error: `Webhook verification error: ${message}` });
    }
  };
}

/**
 * Client-side helper (e.g. for a "Send test webhook" button in the UI, or for
 * an SDK you hand to customers) so signing logic isn't duplicated ad hoc.
 */
export function signWebhookPayload(secret: string, payload: unknown) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const rawBody = JSON.stringify(payload);
  const signature = computeSignature(secret, timestamp, rawBody);
  return {
    headers: {
      "Content-Type": "application/json",
      [TIMESTAMP_HEADER]: timestamp,
      [SIGNATURE_HEADER]: signature,
    },
    body: rawBody,
  };
}
