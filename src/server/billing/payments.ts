import type { PlanId } from "@/core/plans";

/**
 * Payment provider interface (Razorpay, INR).
 *
 * STUB: this is the one part of billing that is not wired to a real provider
 * yet. `createCheckout` always answers { mode: "manual" }: the upgrade request
 * is stored and an admin approves it from /admin/upgrades. To go live,
 * implement Razorpay Orders (POST https://api.razorpay.com/v1/orders with
 * RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET), return { mode: "checkout", … } for
 * the browser's Checkout.js, and verify the payment signature in
 * `verifyPayment` (HMAC-SHA256 of "order_id|payment_id" with the key secret)
 * before marking the request approved with its payment reference.
 */

export interface CheckoutRequest {
  upgradeId: string;
  workspaceId: string;
  plan: PlanId;
  /** Whole rupees. */
  amountInr: number;
  email: string;
}

export type Checkout =
  | { mode: "manual" }
  | { mode: "checkout"; provider: "razorpay"; orderId: string; keyId: string; amountPaise: number; currency: "INR" };

export interface PaymentVerification {
  orderId: string;
  paymentId: string;
  signature: string;
}

export interface PaymentProvider {
  readonly name: "razorpay";
  /** True when keys are configured (the stub still answers "manual"). */
  readonly configured: boolean;
  createCheckout(request: CheckoutRequest): Promise<Checkout>;
  verifyPayment(payment: PaymentVerification): Promise<{ ok: boolean; paymentRef?: string }>;
}

export function paymentProvider(env: Record<string, string | undefined> = process.env): PaymentProvider {
  const configured = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
  return {
    name: "razorpay",
    configured,
    // Stub (see above): every upgrade goes to manual approval.
    createCheckout: async () => ({ mode: "manual" }),
    verifyPayment: async () => ({ ok: false }),
  };
}
