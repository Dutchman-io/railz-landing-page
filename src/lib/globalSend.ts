import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { currencyMeta, formatMoney } from "./currency";
import { api } from "./api";
import { PAYMENT_PURPOSES, type PaymentPurpose } from "@/types/api";

/**
 * Cross-border payout. The sender's local fiat is converted to a stablecoin,
 * which a provider then delivers as local currency to the beneficiary.
 *
 * Mirrors POST /global-send/* on the backend.
 */

export interface GlobalSendCorridor {
  country: string;
  currency: string;
  provider: string;
  rails?: string[];
  /**
   * KYC tier the sender must hold. Read from the server rather than mirrored
   * here: the backend refuses the send on this same number, so a stale copy
   * would either block a send it would have accepted or promise one it will
   * reject after the user has filled the whole form.
   */
  minKycLevel?: number;
  /** Pays the sender's own linked bank account rather than a third party. */
  settlesToOwnAccount?: boolean;
  /** Whether to collect the beneficiary's name as free text. Defaults true. */
  needsBeneficiaryName?: boolean;
  /** Identifier fields this rail needs beyond name + account number. */
  extraFields?: ("routing" | "sort" | "institution" | "transit")[];
  /** The recipient's address fields this corridor needs. A send missing one
   * is refused before anything is debited. Absent where none is needed. */
  addressFields?: ("street" | "city" | "state" | "postalCode")[];
  /** Recipient details beyond name and account (China: CNAPS code, name in
   * Chinese, national ID, shipment tracking). */
  recipientFields?: (
    | "bankCode"
    | "nameInLocalLanguage"
    | "nationalIdNumber"
    | "logisticsTracking"
  )[];
  /** Documents the corridor requires, uploaded before sending. */
  requiredDocuments?: ("invoice" | "contract")[];
  /** The only reasons the corridor takes. Absent: any. */
  allowedPurposes?: PaymentPurpose[];
  /** The smallest send, in the stablecoin, after fees. */
  minAssetAmount?: number;
  /** The continent, for grouping destinations (see lib/regions). */
  region?: string;
  /** The recipient form, field by field; rendered by RecipientSchemaFields. */
  recipientSchema?: RecipientField[];
  /** How it can be paid out (ACH, Wire, Pix, ...), default first, each with
   * how long it usually takes. Absent from an older server. */
  deliveryOptions?: { rail: string; label: string; speed?: string; default?: boolean }[];
}

/**
 * How long a send on `rail` usually takes ("Usually within minutes"): the
 * option the quote priced, else the corridor's default. Null where the
 * route gives no speed -- shown as nothing rather than a guess.
 */
export function deliverySpeed(corridor: GlobalSendCorridor | undefined, rail?: string): string | null {
  const options = Array.isArray(corridor?.deliveryOptions) ? corridor.deliveryOptions : [];
  const option =
    (rail && options.find((o) => o.rail === rail)) || options.find((o) => o.default === true) || options[0];
  return typeof option?.speed === "string" && option.speed.trim() ? option.speed.trim() : null;
}

/** Beneficiary fields a recipient form can ask for. */
export type RecipientFieldKey =
  | "accountHolderName"
  | "accountNumber"
  | "bankName"
  | "bankCode"
  | "phone"
  | "iban"
  | "swiftCode"
  | "nationalIdNumber"
  | "nameInLocalLanguage";

/** One field of a corridor's recipient form, as the server describes it. */
export interface RecipientField {
  key: RecipientFieldKey;
  label: string;
  required: boolean;
  pattern?: string;
  patternHint?: string;
  options?: string[];
  keyboard?: "default" | "number" | "phone";
  placeholder?: string;
}

/** A shipment the payment is for. */
export interface LogisticsTracking {
  trackingNumber: string;
  carrierName: string;
  carrierCode?: string;
}

/** A document backing the payment; `storageKey` from POST /uploads/kyc-document. */
export interface SupportingDocument {
  type: "invoice" | "contract" | "other";
  storageKey: string;
}

export interface GlobalSendBeneficiary {
  accountHolderName: string;
  accountNumber: string;
  bankCode?: string;
  /** US only: ACH or WIRE. */
  rail?: string;
  email?: string;
  phone?: string;
  /** The recipient's own address, where the corridor asks for it. */
  addressLine1?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  bankName?: string;
  iban?: string;
  swiftCode?: string;
  /** China: the recipient's name in Chinese characters. */
  nameInLocalLanguage?: string;
  /** China: the recipient's 18-character national ID. */
  nationalIdNumber?: string;
  logisticsTracking?: LogisticsTracking[];
  documents?: SupportingDocument[];
  extra?: Record<string, unknown>;
}

export interface GlobalSendResult {
  id: string;
  reference: string;
  status: string;
  asset: string | null;
  assetAmount: string | number | null;
  corridor: string;
  currency: string;
  /** The transfer fee taken out of the send; absent from an older server. */
  transferFee?: number;
  /** The reason for payment the send was made with, echoed back. */
  purpose?: PaymentPurpose | null;
  purposeNote?: string | null;
}

/** The labels a customer picks from, in the order they are offered. */
export const PAYMENT_PURPOSE_LABEL: Record<PaymentPurpose, string> = {
  FAMILY_SUPPORT: "Family support",
  EDUCATION: "Education / school fees",
  MEDICAL: "Medical",
  GOODS_PAYMENT: "Payment for goods",
  SERVICES_PAYMENT: "Payment for services",
  SALARY: "Salary / wages",
  TRAVEL: "Travel",
  RENT_PROPERTY: "Rent / property",
  GIFT: "Gift",
  OWN_ACCOUNT_TRANSFER: "Moving my own money",
  OTHER: "Other",
};

export const PAYMENT_PURPOSE_OPTIONS: readonly {
  value: PaymentPurpose;
  label: string;
}[] = PAYMENT_PURPOSES.map((value) => ({
  value,
  label: PAYMENT_PURPOSE_LABEL[value],
}));

export const isPaymentPurpose = (value: unknown): value is PaymentPurpose =>
  typeof value === "string" &&
  (PAYMENT_PURPOSES as readonly string[]).includes(value);

/** The customer-facing label for a purpose code, or null for none/unknown. */
export const paymentPurposeLabel = (value: unknown): string | null =>
  isPaymentPurpose(value) ? PAYMENT_PURPOSE_LABEL[value] : null;

export const PURPOSE_NOTE_MIN = 3;
export const PURPOSE_NOTE_MAX = 140;

/** Whether a reason is complete enough to send: chosen, and described in
 * 3-140 characters when it is Other. The note is only collected for Other. */
export const isPurposeComplete = (
  purpose: PaymentPurpose | null,
  note: string,
): boolean => {
  if (!purpose) return false;
  if (purpose !== "OTHER") return true;
  const length = note.trim().length;
  return length >= PURPOSE_NOTE_MIN && length <= PURPOSE_NOTE_MAX;
};

/** Server codes that mean the reason for payment is missing or incomplete.
 * Their messages are customer-ready. */
export const PAYMENT_PURPOSE_ERROR_CODES: ReadonlySet<string> = new Set([
  "PAYMENT_PURPOSE_REQUIRED",
  "PAYMENT_PURPOSE_NOTE_REQUIRED",
]);

/**
 * Price of a withdrawal to the sender's own bank account (GET
 * /user/withdraw/quote). The fee is charged ON TOP: the bank receives
 * `amount` (what the user typed) and the balance is debited `totalDebited`.
 * A global send to an own-account corridor settles as exactly this withdrawal,
 * so this is its price too.
 */
export interface WithdrawalQuote {
  currency: string;
  /** What the bank account receives: the amount asked for. */
  amount: number;
  fee: number;
  /** What leaves the balance: amount + fee. */
  totalDebited: number;
  feeBps: number;
  feeFlat: number;
}

/** POST /global-send/quote. Indicative: the rate is re-read at initiation. */
export interface GlobalSendQuote {
  sourceAmount: number;
  sourceCurrency: string;
  asset: string;
  assetAmount: number;
  rate: number;
  converted: boolean;
  /** Our fee, in `sourceCurrency`, already out of `assetAmount`. */
  partnerFee: number;
  /**
   * The cross-border transfer fee, in `sourceCurrency`, already out of
   * `assetAmount` like `partnerFee`: what is sent is sourceAmount less both.
   * Always 0 on a domestic payout, which pays the withdrawal fee instead.
   * Optional only so a server that predates it still parses (none charged).
   */
  transferFee?: number;
  /** What converting costs, in `sourceCurrency`: the gap between the market
   * rate and `rate` (our spread). Already inside `rate`, shown so it is not
   * hidden. 0 when nothing converts; absent from an older server. */
  conversionMargin?: number;
  /** That margin in basis points (30 = 0.3%). */
  conversionMarginBps?: number;
  destinationCountry: string;
  destinationCurrency: string;
  /** Estimate only; null where the corridor has no quotable rate. */
  estimatedDestinationAmount: number | null;
  destinationRate: number | null;
  /** The delivering partner's own fee, already taken off the estimate, where
   * it itemises one. Null where its cut is inside its rate, or with no
   * estimate. Optional only so a server that predates it still parses. */
  providerFee?: { amount: number; currency: string } | null;
  /** The delivery option this quote priced, where the corridor offers a
   * choice. Absent from a server that predates delivery options. */
  deliveryRail?: string;
}

export async function getWithdrawalQuote(
  amount: number,
): Promise<WithdrawalQuote> {
  const res = await api.get<{ data: WithdrawalQuote }>(
    `/user/withdraw/quote?amount=${encodeURIComponent(String(amount))}`,
  );
  return res.data;
}

export async function quoteGlobalSend(input: {
  amount: number;
  destinationCountry: string;
  asset?: string;
}): Promise<GlobalSendQuote> {
  // Read-only pricing; nothing is reserved, so a retry is harmless.
  // amountIn 'fiat': the web always asks for the amount in naira, and the
  // server would otherwise read it in USDT for someone holding that much.
  const res = await api.post<{ data: GlobalSendQuote }>(
    "/global-send/quote",
    { ...input, amountIn: "fiat" },
    { retry: true },
  );
  return res.data;
}

/**
 * `amount` of `currency` for a rate: money formatting, with enough places
 * that a rate under one still reads (1 UGX = ₦0.4213, not ₦0.42).
 */
function formatRate(amount: number, currency: string): string {
  if (amount >= 1) return formatMoney(amount, currency);
  const digits = amount.toLocaleString("en-US", {
    maximumSignificantDigits: 4,
  });
  const symbol = currencyMeta(currency)?.symbol;
  return symbol ? `${symbol}${digits}` : `${digits} ${currency}`;
}

/**
 * Every fee on a send abroad as one figure, in the sender's own currency:
 * ours, the transfer fee and the payout partner's (which covers delivery).
 * The partner's is priced in dollars or the destination currency and is
 * turned into the sender's with the quote's own rates. The margin is not
 * added: it is what converting costs, not a fee taken from the amount.
 *
 * Null when the partner's fee is in a currency this cannot convert: the
 * review then shows it on its own line rather than understate the total.
 */
export function sendFeeTotal(quote: GlobalSendQuote): number | null {
  let total = (quote.partnerFee || 0) + (quote.transferFee || 0);
  const fee = quote.providerFee;
  if (fee && fee.amount > 0) {
    const currency = fee.currency.toUpperCase();
    if (currency === quote.sourceCurrency) {
      total += fee.amount;
    } else if (
      currency === quote.destinationCurrency &&
      quote.destinationRate &&
      quote.destinationRate > 0 &&
      quote.rate > 0
    ) {
      total += (fee.amount * quote.rate) / quote.destinationRate;
    } else if (
      (currency === "USD" || currency === quote.asset) &&
      quote.rate > 0
    ) {
      // The asset is a dollar stablecoin: `rate` is the sender's currency
      // per one of it.
      total += fee.amount * quote.rate;
    } else {
      return null;
    }
  }
  return total;
}

/**
 * What one unit of the destination currency costs the customer with every fee
 * included: all they pay over all that arrives. Null where nothing changes
 * currency, or the quote has no estimate to work it out from.
 */
function allInRate(quote: GlobalSendQuote): number | null {
  const received = quote.estimatedDestinationAmount;
  if (quote.sourceCurrency === quote.destinationCurrency) return null;
  if (!received || !(received > 0) || !(quote.sourceAmount > 0)) return null;
  return quote.sourceAmount / received;
}

/** Whether the rate shown already carries the fees (see exchangeRateLabel). */
export function rateIncludesFees(quote: GlobalSendQuote): boolean {
  return allInRate(quote) !== null;
}

/**
 * The rate behind a quote, priced in what the customer pays with: one unit of
 * the destination currency in the sender's ("1 GHS = ₦103.20"), every fee
 * included, so the amount typed over this rate is what arrives. With no
 * estimate it falls back to the conversion alone, before fees; null when
 * nothing converts at all.
 */
export function exchangeRateLabel(quote: GlobalSendQuote): string | null {
  const { sourceCurrency: src, destinationCurrency: dest } = quote;
  const allIn = allInRate(quote);
  if (allIn !== null) return `1 ${dest} = ${formatRate(allIn, src)}`;
  if (quote.destinationRate && quote.destinationRate > 0 && quote.rate > 0) {
    if (src === dest) return null;
    return `1 ${dest} = ${formatRate(quote.rate / quote.destinationRate, src)}`;
  }
  if (quote.converted && quote.rate > 0) {
    return `1 ${quote.asset} = ${formatRate(quote.rate, src)}`;
  }
  return null;
}

/** `value`, once it has stopped changing for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * A live quote for the amount being typed, for showing the rate and what
 * arrives before review. Asked once typing pauses, kept briefly, never
 * retried on a refusal (an amount under the minimum is refused, and the
 * review explains that). Off for an own-account withdrawal.
 */
export function useGlobalSendPreview(input: {
  amount: number;
  destinationCountry: string;
  asset: string;
  enabled: boolean;
}) {
  const amount = useSettled(input.amount, 500);
  const ready =
    input.enabled &&
    !!input.destinationCountry &&
    !!input.asset &&
    Number.isFinite(amount) &&
    amount > 0;
  return useQuery({
    queryKey: [
      "global-send-preview",
      input.destinationCountry,
      input.asset,
      amount,
    ],
    queryFn: () =>
      quoteGlobalSend({
        amount,
        destinationCountry: input.destinationCountry,
        asset: input.asset,
      }),
    enabled: ready,
    staleTime: 30_000,
    retry: false,
    // While a new amount is priced, keep showing the last rate rather than
    // flashing it away.
    placeholderData: (previous) => previous,
  });
}

export const CORRIDORS_KEY = ["global-send-corridors"] as const;

/** Corridors and their tier requirements. Effectively static, so cached long. */
export function useCorridors() {
  return useQuery({
    queryKey: CORRIDORS_KEY,
    queryFn: getCorridors,
    staleTime: 30 * 60 * 1000,
  });
}

export async function getCorridors(): Promise<GlobalSendCorridor[]> {
  const res = await api.get<{
    data?: GlobalSendCorridor[] | { corridors?: GlobalSendCorridor[] };
  }>("/global-send/corridors");
  // The list is relayed from the partner API; a wrapped or missing payload must
  // land as "no corridors", never as a non-array the send form then calls
  // .find() on and crashes.
  const body = res.data;
  const list = Array.isArray(body) ? body : body?.corridors;
  return Array.isArray(list) ? list : [];
}

export async function initiateGlobalSend(input: {
  amount: number;
  destinationCountry: string;
  asset?: string;
  beneficiary: GlobalSendBeneficiary;
  /** Idempotency key — a retry must not debit twice. */
  reference?: string;
  /**
   * The invoice this payment is for, from uploadInvoice(). Required by the
   * server for a business account and ignored for a personal one, so the app
   * sends it rather than deciding who needs it.
   */
  invoiceId?: string;
  /**
   * Reason for payment. Required by the server on every cross-border
   * corridor; omitted on a withdrawal to the sender's own bank at home.
   */
  purpose?: PaymentPurpose;
  /** Describes the reason; required (3-140 characters) when it is OTHER. */
  purposeNote?: string;
  /** Authenticator code, when the account has 2FA on. Not part of the action:
   * the same send resubmitted with a code keeps its reference. */
  twoFactorCode?: string;
}): Promise<GlobalSendResult> {
  const res = await api.post<{ data: GlobalSendResult }>(
    "/global-send/initiate",
    // Always in the sender's own currency on the web; see quoteGlobalSend.
    { ...input, amountIn: "fiat" },
    // Never auto-retry a debit: a retried request that the server did receive
    // would look like a failure here while the money had already moved.
    { idempotencyKey: input.reference, retry: false },
  );
  return res.data;
}

/**
 * The naira to send for the recipient to get about `target` of their own
 * currency -- the "They receive" side of the amount switch.
 *
 * The partner quotes only one way (an amount in the sender's currency, see
 * amountIn), and fees sit between the two figures (some flat, some a share,
 * the delivering partner's own off the far end), so the naira is found by
 * asking: a first guess from the market rates, then up to two corrections
 * from what each quote says arrives. Rounded up to whole naira, so the
 * estimate never falls short of what was asked. What arrives stays an
 * estimate either way: the delivering partner sets it at payout.
 */
export async function solveSendForReceive(input: {
  target: number;
  destinationCountry: string;
  asset: string;
}): Promise<{ amount: number; quote: GlobalSendQuote; target: number }> {
  const ask = (amount: number) =>
    quoteGlobalSend({ amount, destinationCountry: input.destinationCountry, asset: input.asset });
  const received = (q: GlobalSendQuote) => {
    if (q.estimatedDestinationAmount === null) {
      throw new Error("This destination does not quote what arrives, so enter the amount you send instead.");
    }
    return q.estimatedDestinationAmount;
  };

  // A probe big enough to sit above any corridor minimum, for the rate.
  const PROBE = 1_000_000;
  let prevAmount = PROBE;
  let prevGot = received(await ask(PROBE));
  if (!(prevGot > 0)) throw new Error("We could not price this destination just now.");

  let amount = Math.ceil((input.target / prevGot) * PROBE);
  let quote = await ask(amount);
  for (let i = 0; i < 2; i++) {
    const got = received(quote);
    // Close enough: within a hundredth of the recipient's currency, or 0.1%.
    if (got >= input.target && got - input.target <= Math.max(0.01, input.target * 0.001)) break;
    // Secant step between the last two quotes; the relation is near linear.
    const slope = (got - prevGot) / (amount - prevAmount);
    if (!Number.isFinite(slope) || slope <= 0) break;
    const next = Math.ceil(amount + (input.target - got) / slope);
    if (next === amount) break;
    prevAmount = amount;
    prevGot = got;
    amount = next;
    quote = await ask(amount);
  }
  return { amount, quote, target: input.target };
}

/** solveSendForReceive for the amount being typed, once typing pauses. */
export function useReceiveSolve(input: {
  target: number;
  destinationCountry: string;
  asset: string;
  enabled: boolean;
}) {
  const target = useSettled(input.target, 600);
  return useQuery({
    queryKey: ["global-send-receive", input.destinationCountry, input.asset, target],
    queryFn: () =>
      solveSendForReceive({ target, destinationCountry: input.destinationCountry, asset: input.asset }),
    enabled:
      input.enabled && !!input.destinationCountry && !!input.asset && Number.isFinite(target) && target > 0,
    staleTime: 30_000,
    retry: false,
  });
}
